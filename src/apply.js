// Shared engine for enable / sync / disable / pack / rules.
// Applying to a target always starts from the settings file with CSA's previous
// changes taken out, so re-running never piles up stale rules.
const fs = require('fs');
const path = require('path');
const { readSettings } = require('./settings/read');
const { atomicWriteJson } = require('./settings/write');
const {
  mergeSettings,
  addedRules,
  stripCsa,
  findCsaHook,
  LISTS,
} = require('./settings/merge');
const { composeRules, availablePacks, loadPack } = require('./rules');
const { createBackup, listBackups, readManifest, restoreTarget } = require('./settings/backup');
const { hookCommand } = require('./hooks/install');
const { getTarget, setTarget, removeTarget } = require('./state');
const pkg = require('../package.json');

const LEGACY_RULES = require('./rules/legacy.json');

function samePath(a, b) {
  const x = path.resolve(a);
  const y = path.resolve(b);
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
}

// For a local target (<project>/.claude/settings.local.json) the project dir.
function projectDirOf(target) {
  return target.scope === 'local' ? path.dirname(path.dirname(target.path)) : null;
}

function allShippedRules() {
  const set = new Set();
  const add = (src) => LISTS.forEach((k) => (src[k] || []).forEach((r) => set.add(r)));
  add(require('./rules/core-allow.json'));
  add(require('./rules/core-deny.json'));
  add(LEGACY_RULES);
  for (const name of availablePacks()) add(loadPack(name));
  return set;
}

// Oldest backup of this file that has no CSA hook in it = the pre-CSA state.
function findPristineBackup(filePath) {
  const backups = listBackups().slice().reverse(); // oldest first
  for (const b of backups) {
    const manifest = readManifest(b.path);
    const t = manifest && manifest.targets.find((x) => samePath(x.originalPath, filePath));
    if (!t) continue;
    if (!t.existed) return { dir: b.path, data: null };
    try {
      const { data } = readSettings(path.join(b.path, t.backupFile));
      if (!findCsaHook(data)) return { dir: b.path, data };
    } catch (_) {
      // unreadable backup, keep looking
    }
  }
  return null;
}

// Settings written by CSA 0.1.x have no state entry. Work out which rules CSA
// added: shipped rules that are not in the pre-CSA backup.
function legacyAdded(filePath, data) {
  const shipped = allShippedRules();
  const pristine = findPristineBackup(filePath);
  const before = (pristine && pristine.data && pristine.data.permissions) || {};
  const perms = data.permissions || {};
  const added = {};
  for (const k of LISTS) {
    const had = new Set(before[k] || []);
    added[k] = (perms[k] || []).filter((r) => shipped.has(r) && !had.has(r));
  }
  return { added, pristineBackup: pristine ? pristine.dir : null, createdFile: Boolean(pristine && !pristine.data) };
}

function emptyPerms() {
  return { allow: [], ask: [], deny: [] };
}

function diffAdded(prev, next) {
  const plus = [];
  const minus = [];
  for (const k of LISTS) {
    const p = new Set((prev && prev[k]) || []);
    const n = new Set((next && next[k]) || []);
    for (const r of n) if (!p.has(r)) plus.push(`${k}: ${r}`);
    for (const r of p) if (!n.has(r)) minus.push(`${k}: ${r}`);
  }
  return { plus, minus };
}

// What CSA currently owns in this file, and the file with that taken out.
function currentOwnership(target, data, state) {
  const entry = getTarget(state, target.path);
  if (entry) {
    return {
      entry,
      prevAdded: entry.added || emptyPerms(),
      pristineBackup: entry.pristineBackup || null,
      createdFile: Boolean(entry.createdFile),
      legacy: false,
    };
  }
  if (findCsaHook(data)) {
    const l = legacyAdded(target.path, data);
    return { entry: null, prevAdded: l.added, pristineBackup: l.pristineBackup, createdFile: l.createdFile, legacy: true };
  }
  return null;
}

/**
 * Apply CSA to one settings file.
 * @param {{scope:string,path:string}} target
 * @param {{packs:string[], edits?:boolean, state:object, dryRun?:boolean}} opts
 */
function applyTarget(target, { packs, edits = false, state, dryRun = false }) {
  const { exists, data } = readSettings(target.path);
  const own = currentOwnership(target, data, state);

  let pristineBackup = own && own.pristineBackup;
  let createdFile = own ? own.createdFile : !exists;
  let backupDir = null;
  if (!own && !dryRun) {
    backupDir = createBackup([target]).dir;
    pristineBackup = backupDir;
  }

  const base = own ? stripCsa(data, own.prevAdded) : data;
  const rules = composeRules({ packs, cwd: projectDirOf(target) || undefined, includeProject: target.scope === 'local' });
  const { next, droppedAllow } = mergeSettings(base, rules, hookCommand());
  const added = addedRules((base.permissions || {}), next.permissions);
  const changed = JSON.stringify(next) !== JSON.stringify(data);

  if (!dryRun) {
    if (changed) atomicWriteJson(target.path, next);
    setTarget(state, target.path, {
      scope: target.scope,
      packs,
      edits,
      added,
      csaVersion: pkg.version,
      appliedAt: new Date().toISOString(),
      pristineBackup,
      createdFile,
    });
  }

  return {
    scope: target.scope,
    path: target.path,
    changed,
    created: !exists && !dryRun,
    legacy: Boolean(own && own.legacy),
    backupDir,
    droppedAllow,
    rules,
    diff: diffAdded(own ? own.prevAdded : emptyPerms(), added),
  };
}

/**
 * Remove CSA from one settings file. By default only CSA's own rules and hook
 * are removed, so edits you made after `enable` stay. With `restore`, the file
 * is put back exactly as it was before CSA first touched it.
 */
function removeTarget_(target, { state, restore = false }) {
  if (!fs.existsSync(target.path)) {
    removeTarget(state, target.path);
    return { scope: target.scope, path: target.path, action: 'missing' };
  }
  const { data } = readSettings(target.path);
  const own = currentOwnership(target, data, state);
  if (!own) return { scope: target.scope, path: target.path, action: 'not-managed' };

  if (restore) {
    if (!own.pristineBackup) {
      const err = new Error(`No pre-CSA backup found for ${target.path}. Run without --restore.`);
      err.exitCode = 2;
      throw err;
    }
    const r = restoreTarget(own.pristineBackup, target.path);
    removeTarget(state, target.path);
    return { scope: target.scope, path: target.path, action: r ? r.action : 'restore-failed', backup: own.pristineBackup };
  }

  const next = stripCsa(data, own.prevAdded);
  if (own.createdFile && Object.keys(next).length === 0) {
    fs.unlinkSync(target.path);
    removeTarget(state, target.path);
    return { scope: target.scope, path: target.path, action: 'removed' };
  }
  atomicWriteJson(target.path, next);
  removeTarget(state, target.path);
  return { scope: target.scope, path: target.path, action: 'cleaned' };
}

module.exports = {
  applyTarget,
  removeTarget: removeTarget_,
  currentOwnership,
  legacyAdded,
  findPristineBackup,
  projectDirOf,
  diffAdded,
};
