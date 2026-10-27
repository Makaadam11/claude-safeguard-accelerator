// csa init — run at the start of a project. Detects the stack, suggests packs,
// lists config gotchas, and optionally applies the packs and writes the facts
// into CLAUDE.md so Claude reads them every session.
const { detectProject, writeClaudeMd } = require('../detect');
const { resolveTargets, ensureDir, csaHome } = require('../settings/paths');
const { installHook } = require('../hooks/install');
const { readState, writeState, getTarget } = require('../state');
const { applyTarget } = require('../apply');
const { markEnabled } = require('../stats/recorder');
const { printResult, handleGitignore } = require('./enable');
const log = require('../util/logger');

async function run(opts = {}) {
  const cwd = process.cwd();
  const result = detectProject(cwd);
  if (opts.json) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    return result;
  }

  log.header('Claude Safeguard Accelerator — init');
  log.kv('project', cwd);

  log.header('Suggested packs');
  if (!result.packs.length) log.kv('(none detected)', 'core rules only');
  for (const p of result.packs) log.kv(p.name, `found ${p.reason}`);

  log.header('Project facts');
  if (!result.facts.length) log.kv('(nothing notable)', '');
  for (const f of result.facts) log.info(f);

  if (result.warnings.length) {
    log.header('Config conflicts');
    for (const w of result.warnings) log.warn(w);
  }

  const suggested = result.packs.map((p) => p.name);
  if (opts.edits) suggested.push('edits', 'git-write');

  if (opts.apply) {
    ensureDir(csaHome());
    installHook();
    const state = readState();
    log.header('Applying');
    const results = [];
    for (const t of resolveTargets({ scope: opts.global ? 'both' : 'local' })) {
      const entry = getTarget(state, t.path);
      // Global settings get only the generic packs; project packs stay local.
      const forTarget = t.scope === 'global' ? suggested.filter((p) => ['git', 'git-write', 'edits'].includes(p)) : suggested;
      const packs = Array.from(new Set([...((entry && entry.packs) || []), ...forTarget]));
      const r = applyTarget(t, { packs, edits: packs.includes('edits'), state });
      log.kv(`${t.scope} packs`, packs.join(', ') || '(core only)');
      printResult(r);
      results.push(r);
    }
    writeState(state);
    markEnabled();
    handleGitignore(results, cwd);
  }

  if (opts.claudeMd) {
    const file = writeClaudeMd(cwd, result);
    log.success(`project facts written to ${file}`);
  }

  if (!opts.apply || !opts.claudeMd) {
    log.header('Next');
    if (!opts.apply) log.info(`csa init --apply        enable CSA here with: ${suggested.join(', ') || 'core only'}`);
    if (!opts.claudeMd) log.info('csa init --claude-md    save the facts above into CLAUDE.md for Claude to read');
  }
  return result;
}

module.exports = { run };
