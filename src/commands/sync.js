// Re-apply CSA to every settings file it manages, with the packs chosen
// earlier. Run after upgrading CSA or editing your custom rules.
const fs = require('fs');
const { resolveTargets } = require('../settings/paths');
const { readSettings } = require('../settings/read');
const { findCsaHook } = require('../settings/merge');
const { installHook } = require('../hooks/install');
const { readState, writeState, listTargets, getTarget } = require('../state');
const { applyTarget } = require('../apply');
const log = require('../util/logger');

// Files managed by CSA: everything in state, plus the global/current-project
// files that an older CSA version patched before state.json existed.
function managedTargets(state) {
  const out = listTargets(state)
    .filter((t) => fs.existsSync(t.path))
    .map((t) => ({ scope: t.scope, path: t.path, packs: t.packs || [], edits: Boolean(t.edits) }));
  for (const t of resolveTargets({ scope: 'both' })) {
    if (getTarget(state, t.path) || !fs.existsSync(t.path)) continue;
    try {
      if (findCsaHook(readSettings(t.path).data)) out.push({ ...t, packs: ['git'], edits: false, legacy: true });
    } catch (_) {
      // invalid JSON: doctor reports it
    }
  }
  return out;
}

function syncAll({ dryRun = false, quiet = false, filter } = {}) {
  const state = readState();
  let targets = managedTargets(state);
  if (filter) targets = targets.filter(filter);
  if (!dryRun && targets.length) installHook();
  const results = targets.map((t) => {
    const r = applyTarget(t, { packs: t.packs, edits: t.edits, state, dryRun });
    if (!quiet) {
      const what = r.diff.plus.length || r.diff.minus.length
        ? `+${r.diff.plus.length} / -${r.diff.minus.length} rules`
        : r.changed ? 'hook/format updated' : 'up to date';
      log.success(`${r.scope} [${t.packs.join(', ') || 'core'}]: ${what}  ${r.path}`);
      if (dryRun) {
        r.diff.plus.forEach((x) => log.kv('  +', x));
        r.diff.minus.forEach((x) => log.kv('  -', x));
      }
    }
    return r;
  });
  if (!dryRun) writeState(state);
  return results;
}

async function run(opts = {}) {
  log.header(`Claude Safeguard Accelerator — sync${opts.dryRun ? ' (dry run)' : ''}`);
  const results = syncAll({ dryRun: Boolean(opts.dryRun) });
  if (results.length === 0) {
    log.warn('Nothing to sync: CSA is not enabled anywhere. Run `csa enable` first.');
  } else if (!opts.dryRun) {
    log.success(`Synced ${results.length} settings file(s) with CSA's current rules and hook.`);
  }
  return results;
}

module.exports = { run, syncAll, managedTargets };
