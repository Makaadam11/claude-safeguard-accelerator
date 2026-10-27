const fs = require('fs');
const { resolveTargets } = require('../settings/paths');
const { uninstallHook, installedHookPath } = require('../hooks/install');
const { markDisabled } = require('../stats/recorder');
const { readState, writeState, listTargets } = require('../state');
const { removeTarget } = require('../apply');
const { parseScope } = require('./enable');
const log = require('../util/logger');

const MESSAGES = {
  cleaned: 'removed CSA rules + hook',
  removed: 'deleted (file was created by CSA)',
  restored: 'restored pre-CSA backup',
  'not-managed': 'not managed by CSA, left alone',
  missing: 'file no longer exists',
};

async function run(opts = {}) {
  log.header('Claude Safeguard Accelerator — disable');
  const state = readState();

  // --all: every file CSA manages (global and every project).
  const targets = opts.all
    ? listTargets(state).map((t) => ({ scope: t.scope, path: t.path }))
    : resolveTargets({ scope: parseScope(opts) });

  const results = targets.map((t) => {
    const r = removeTarget(t, { state, restore: Boolean(opts.restore) });
    log.success(`${t.scope}: ${MESSAGES[r.action] || r.action} (${t.path})`);
    return r;
  });
  writeState(state);

  // Other projects may still point at the hook script; keep it while they do.
  const remaining = listTargets(state).filter((t) => fs.existsSync(t.path));
  if (remaining.length === 0) {
    uninstallHook();
    log.success(`hook removed: ${installedHookPath()}`);
    markDisabled();
  } else {
    log.info(`hook kept: ${remaining.length} other settings file(s) still use CSA (see \`csa status\`)`);
  }
  log.success('Done. Backups are kept under ~/.claude/csa/backups.');
  return { results };
}

module.exports = { run };
