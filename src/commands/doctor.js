// csa doctor — checks that CSA's settings still match what current Claude Code
// expects. Catches settings written by older CSA versions (wrong hook timeout
// unit, hook only on Bash, rules Claude Code never matches) and offers --fix.
const fs = require('fs');
const { execSync } = require('child_process');
const { readSettings } = require('../settings/read');
const { installedHookPath, sourceHookPath } = require('../hooks/install');
const { findCsaHook, HOOK_MATCHER, CSA_MARKER } = require('../settings/merge');
const { validateRule, LISTS } = require('../rules');
const { readState, getTarget } = require('../state');
const { managedTargets, syncAll } = require('./sync');
const { localGitignoreWarning } = require('../util/git');
const pkg = require('../../package.json');
const log = require('../util/logger');

function checkTarget(t, state, hookExists) {
  const errors = [];
  const fixable = [];
  const warnings = [];
  let data;
  try {
    data = readSettings(t.path).data;
  } catch (e) {
    errors.push(`invalid JSON: ${e.message}`);
    return { errors, fixable, warnings };
  }

  const hook = findCsaHook(data);
  if (!hook) {
    fixable.push('CSA hook entry is missing');
  } else {
    const h = (hook.hooks || [])[0] || {};
    if (!hook.matcher || !/\bRead\b/.test(hook.matcher) || !/\bEdit\b/.test(hook.matcher)) {
      fixable.push(`hook matcher is "${hook.matcher || ''}": secret/system path protection for Read/Write/Edit is OFF (expected "${HOOK_MATCHER}")`);
    }
    if (hook.matcher && !/mcp__/.test(hook.matcher)) {
      fixable.push(`hook matcher is "${hook.matcher}": MCP tools (e.g. a filesystem server) are not checked for secret paths (expected "${HOOK_MATCHER}")`);
    }
    if (typeof h.timeout === 'number' && h.timeout > 600) {
      fixable.push(`hook timeout is ${h.timeout}: Claude Code reads this in seconds, not milliseconds`);
    }
    if (hook.__csa === CSA_MARKER) fixable.push('hook uses the old "__csa" marker key (not part of the Claude Code settings schema)');
    if (!hookExists) errors.push('hook command points to a script that does not exist');
  }

  const entry = getTarget(state, t.path);
  if (!entry) fixable.push('written by CSA 0.1.x (no state record)');
  else if (entry.csaVersion !== pkg.version) fixable.push(`rules were applied by CSA ${entry.csaVersion}, current is ${pkg.version}`);

  const perms = data.permissions || {};
  for (const k of LISTS) {
    for (const r of perms[k] || []) {
      for (const p of validateRule(r)) warnings.push(`${k}: ${p}`);
    }
  }
  const deny = new Set(perms.deny || []);
  const overlap = (perms.allow || []).filter((r) => deny.has(r));
  if (overlap.length) warnings.push(`allow and deny both contain: ${overlap.join(', ')} (deny wins)`);
  return { errors, fixable, warnings };
}

async function run(opts = {}) {
  log.header('Claude Safeguard Accelerator — doctor');
  let errors = 0;
  let fixable = 0;

  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor >= 18) log.success(`node ${process.versions.node}`);
  else {
    log.error(`node ${process.versions.node} (need >= 18)`);
    errors++;
  }
  try {
    const v = execSync('claude --version', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    log.success(`claude CLI: ${v}`);
  } catch (_) {
    log.warn('claude CLI not on PATH; cannot confirm the Claude Code version');
  }

  const hookPath = installedHookPath();
  const hookExists = fs.existsSync(hookPath);
  const state = readState();
  const targets = managedTargets(state);

  if (targets.length === 0) {
    log.info('CSA is not enabled anywhere. Run `csa init` in a project or `csa enable`.');
  } else if (!hookExists) {
    log.error(`hook script missing: ${hookPath}`);
    errors++;
  } else if (fs.readFileSync(hookPath, 'utf8') !== fs.readFileSync(sourceHookPath(), 'utf8')) {
    log.warn('installed hook script is from another CSA version');
    fixable++;
  } else {
    log.success(`hook script up to date: ${hookPath}`);
  }

  for (const t of targets) {
    log.header(`${t.scope}: ${t.path}`);
    const r = checkTarget(t, state, hookExists);
    r.errors.forEach((m) => log.error(m));
    r.fixable.forEach((m) => log.warn(`${m}  [fixable]`));
    r.warnings.forEach((m) => log.warn(m));
    if (!r.errors.length && !r.fixable.length && !r.warnings.length) log.success('ok');
    errors += r.errors.length;
    fixable += r.fixable.length;
  }

  const gi = localGitignoreWarning();
  if (gi) log.warn(gi);

  if (fixable && opts.fix) {
    log.header('Fixing');
    syncAll();
    log.success('Re-applied current rules and hook. Run `csa doctor` again to confirm.');
    fixable = 0;
  }

  if (errors || fixable) {
    log.header(`${errors} error(s), ${fixable} fixable issue(s).${fixable ? ' Run `csa doctor --fix` (or `csa sync`).' : ''}`);
    const err = new Error('doctor found issues');
    err.exitCode = 3;
    err.quiet = true;
    throw err;
  }
  log.header('All good.');
}

module.exports = { run, checkTarget };
