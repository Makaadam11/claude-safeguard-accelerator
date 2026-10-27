// csa pack add|remove <names>  — change packs without retyping the whole set.
const { resolveTargets, ensureDir, csaHome } = require('../settings/paths');
const { availablePacks } = require('../rules');
const { installHook } = require('../hooks/install');
const { readState, writeState, getTarget } = require('../state');
const { applyTarget } = require('../apply');
const { printResult, splitList, handleGitignore } = require('./enable');
const log = require('../util/logger');

function packScope(opts) {
  if (opts.global && opts.local) return 'both';
  if (opts.global) return 'global';
  return 'local'; // packs are usually project-specific
}

async function run(action, names, opts = {}) {
  if (!['add', 'remove'].includes(action)) {
    const err = new Error('Usage: csa pack add|remove <names> [--global|--local]');
    err.exitCode = 1;
    throw err;
  }
  const requested = names.flatMap(splitList);
  const avail = availablePacks();
  const unknown = requested.filter((p) => !avail.includes(p));
  if (!requested.length || unknown.length) {
    const err = new Error(`${unknown.length ? `Unknown pack(s): ${unknown.join(', ')}. ` : ''}Available: ${avail.join(', ')}`);
    err.exitCode = 1;
    throw err;
  }

  ensureDir(csaHome());
  installHook();
  const state = readState();
  log.header(`Claude Safeguard Accelerator — pack ${action}`);
  const results = [];
  for (const t of resolveTargets({ scope: packScope(opts) })) {
    const entry = getTarget(state, t.path);
    const current = entry ? entry.packs || [] : ['git'];
    const packs = action === 'add'
      ? Array.from(new Set([...current, ...requested]))
      : current.filter((p) => !requested.includes(p));
    const edits = packs.includes('edits');
    const r = applyTarget(t, { packs, edits, state });
    log.kv(`${t.scope} packs`, packs.join(', ') || '(core only)');
    printResult(r);
    results.push(r);
  }
  writeState(state);
  handleGitignore(results);
}

module.exports = { run };
