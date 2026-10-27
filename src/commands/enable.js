const { resolveTargets, ensureDir, csaHome } = require('../settings/paths');
const { availablePacks } = require('../rules');
const { installHook } = require('../hooks/install');
const { markEnabled } = require('../stats/recorder');
const { readState, writeState } = require('../state');
const { applyTarget } = require('../apply');
const { localGitignoreWarning, ignoreLocalSettings } = require('../util/git');
const log = require('../util/logger');

function parseScope(opts) {
  if (opts.global && !opts.local) return 'global';
  if (opts.local && !opts.global) return 'local';
  return 'both';
}

function splitList(s) {
  return (s || '').split(',').map((x) => x.trim()).filter(Boolean);
}

function parsePacks(opts) {
  const avail = availablePacks();
  const requested = splitList(opts.pack);

  // Default: include `git` unless packs were picked explicitly or --no-git.
  if (requested.length === 0 && opts.git !== false) requested.push('git');

  // --edits adds Write/Edit/NotebookEdit plus mutating git commands.
  if (opts.edits) {
    for (const p of ['edits', 'git-write']) if (!requested.includes(p)) requested.push(p);
  }

  const unknown = requested.filter((p) => !avail.includes(p));
  if (unknown.length) {
    const err = new Error(`Unknown pack(s): ${unknown.join(', ')}. Available: ${avail.join(', ')}`);
    err.code = 'CSA_UNKNOWN_PACK';
    throw err;
  }
  return Array.from(new Set(requested));
}

// If CSA just created settings.local.json, git-ignore it like Claude Code
// would. If the file already existed, only warn: that's the user's call.
function handleGitignore(results, cwd = process.cwd()) {
  if (results.some((r) => r.scope === 'local' && r.created) && ignoreLocalSettings(cwd)) {
    log.success('added .claude/settings.local.json to .gitignore');
    return;
  }
  const warning = localGitignoreWarning(cwd);
  if (warning) log.warn(warning);
}

function printResult(r) {
  if (r.legacy) log.info(`${r.scope}: migrated settings written by an older CSA version`);
  if (r.backupDir) log.success(`backup (${r.scope}): ${r.backupDir}`);
  log.success(`${r.changed ? 'patched' : 'up to date'} ${r.scope}: ${r.path}`);
  if (r.diff.plus.length || r.diff.minus.length) {
    log.kv('  rules', `+${r.diff.plus.length} / -${r.diff.minus.length}`);
  }
  if (r.droppedAllow.length) {
    log.warn(`${r.scope}: ${r.droppedAllow.length} allow/ask rule(s) skipped because a deny rule wins`);
  }
}

async function run(opts = {}) {
  ensureDir(csaHome());
  const scope = parseScope(opts);
  const packs = parsePacks(opts);
  const targets = resolveTargets({ scope });

  log.header('Claude Safeguard Accelerator — enable');
  log.kv('scope', scope);
  log.kv('packs', packs.length ? packs.join(', ') : '(core only)');
  if (opts.edits) log.kv('edits mode', 'ON (Write/Edit/NotebookEdit + git-write)');

  installHook();
  log.success('hook installed (Bash + file tools)');

  const state = readState();
  const results = targets.map((t) => {
    const r = applyTarget(t, { packs, edits: Boolean(opts.edits), state });
    printResult(r);
    return r;
  });
  writeState(state);

  const first = results[0];
  log.kv('allow rules', String(first.rules.allow.length));
  log.kv('ask rules', String(first.rules.ask.length));
  log.kv('deny rules', String(first.rules.deny.length));

  if (targets.some((t) => t.scope === 'local')) handleGitignore(results);

  markEnabled();
  log.success('CSA active. `csa status` to verify, `csa disable` to revert.');
  return { scope, packs, targets: results };
}

module.exports = { run, parsePacks, parseScope, printResult, splitList, handleGitignore };
