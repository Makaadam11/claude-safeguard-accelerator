const fs = require('fs');
const path = require('path');
const { globalSettingsPath, localSettingsPath } = require('../settings/paths');
const { readSettings } = require('../settings/read');
const { findCsaHook } = require('../settings/merge');
const { installedHookPath } = require('../hooks/install');
const { readStats } = require('../stats/recorder');
const { readState, getTarget, listTargets } = require('../state');
const pkg = require('../../package.json');
const log = require('../util/logger');

function samePath(a, b) {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}

function describeTarget(label, filePath, state) {
  if (!fs.existsSync(filePath)) {
    log.kv(label, '(not present)');
    return { label, path: filePath, exists: false, managed: false };
  }
  const { data } = readSettings(filePath);
  const managed = Boolean(findCsaHook(data));
  const perms = data.permissions || {};
  log.kv(label, filePath);
  log.kv('  managed', managed ? 'yes' : 'no');
  log.kv('  allow / ask / deny', `${(perms.allow || []).length} / ${(perms.ask || []).length} / ${(perms.deny || []).length}`);
  const entry = getTarget(state, filePath);
  if (entry) {
    log.kv('  packs', (entry.packs || []).join(', ') || '(core only)');
    if (entry.csaVersion !== pkg.version) log.kv('  applied by', `CSA ${entry.csaVersion} — run \`csa sync\``);
  } else if (managed) {
    log.kv('  applied by', 'CSA 0.1.x — run `csa sync` to migrate');
  }
  return {
    label,
    path: filePath,
    exists: true,
    managed,
    allow: (perms.allow || []).length,
    ask: (perms.ask || []).length,
    deny: (perms.deny || []).length,
  };
}

async function run() {
  log.header(`Claude Safeguard Accelerator v${pkg.version}`);
  const hookPath = installedHookPath();
  const hookInstalled = fs.existsSync(hookPath);
  log.kv('hook', hookInstalled ? hookPath : '(not installed)');

  const stats = readStats();
  log.kv('enabled at', stats.enabledAt || '(never)');
  if (stats.disabledAt) log.kv('disabled at', stats.disabledAt);

  const state = readState();
  log.header('Settings');
  const g = describeTarget('global', globalSettingsPath(), state);
  const l = describeTarget('local', localSettingsPath(), state);

  const others = listTargets(state).filter((t) => !samePath(t.path, g.path) && !samePath(t.path, l.path));
  if (others.length) {
    log.header('Other projects using CSA');
    others.forEach((t) => log.kv((t.packs || []).join(',') || 'core', t.path));
  }

  const active = hookInstalled && (g.managed || l.managed);
  log.header('Overall');
  log.kv('state', active ? 'ACTIVE' : 'inactive');
  return { active, hookInstalled, global: g, local: l };
}

module.exports = { run };
