const fs = require('fs');
const path = require('path');
const jsonc = require('jsonc-parser');
const { claudeHome } = require('../settings/paths');

const RULES_DIR = __dirname;
const PACKS_DIR = path.join(RULES_DIR, 'packs');
const LISTS = ['allow', 'ask', 'deny'];

function loadJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function asList(v) {
  return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
}

function loadCoreAllow() {
  return loadJson(path.join(RULES_DIR, 'core-allow.json'));
}

function loadCoreDeny() {
  return loadJson(path.join(RULES_DIR, 'core-deny.json'));
}

function availablePacks() {
  if (!fs.existsSync(PACKS_DIR)) return [];
  return fs
    .readdirSync(PACKS_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.replace(/\.json$/, ''))
    .sort();
}

function loadPack(name) {
  const p = path.join(PACKS_DIR, `${name}.json`);
  if (!/^[a-z0-9-]+$/.test(name) || !fs.existsSync(p)) {
    const err = new Error(`Unknown pack: ${name}. Available: ${availablePacks().join(', ')}`);
    err.code = 'CSA_UNKNOWN_PACK';
    err.exitCode = 1;
    throw err;
  }
  return loadJson(p);
}

// --- custom rules ---------------------------------------------------------------
// Two places for your own rules, same format ({allow, ask, deny}):
//   ~/.claude/csa/rules.user.json   applies everywhere CSA is enabled
//   ./.claude/csa.json              applies to this project (safe to commit)

function userRulesPath() {
  return path.join(claudeHome(), 'csa', 'rules.user.json');
}

function projectRulesPath(cwd = process.cwd()) {
  return path.join(cwd, '.claude', 'csa.json');
}

function readRulesFile(p) {
  const empty = { allow: [], ask: [], deny: [] };
  if (!fs.existsSync(p)) return empty;
  const errors = [];
  const data = jsonc.parse(fs.readFileSync(p, 'utf8'), errors, { allowTrailingComma: true });
  if (errors.length || !data || typeof data !== 'object') {
    const err = new Error(`Invalid JSON in ${p}. Fix or delete it, then retry.`);
    err.code = 'CSA_INVALID_JSON';
    err.exitCode = 2;
    throw err;
  }
  const out = { ...data };
  for (const k of LISTS) out[k] = asList(data[k]);
  return out;
}

function loadUserRules() {
  return readRulesFile(userRulesPath());
}

function loadProjectRules(cwd) {
  return readRulesFile(projectRulesPath(cwd));
}

// Rule syntax check. Returns a list of problems (empty = fine).
function validateRule(rule) {
  const problems = [];
  if (typeof rule !== 'string' || !rule.trim()) return ['empty rule'];
  const m = /^([A-Za-z][\w-]*)(?:\((.*)\))?$/s.exec(rule.trim());
  if (!m) return [`"${rule}" is not in Tool or Tool(specifier) form`];
  const [, tool, spec] = m;
  if (spec !== undefined && spec.trim() === '') problems.push(`"${rule}" has an empty specifier; use "${tool}"`);
  if (tool === 'Bash' && spec && /:\*./.test(spec)) {
    problems.push(`"${rule}": the ":*" wildcard only works at the end of a pattern`);
  }
  if ((tool === 'Write' || tool === 'Glob' || tool === 'NotebookEdit') && spec !== undefined) {
    problems.push(
      `"${rule}": Claude Code never matches ${tool}(path) rules; use "Edit(${spec})" or "Read(${spec})" for paths, or bare "${tool}"`
    );
  }
  if (tool === 'Grep' && spec !== undefined) {
    problems.push(`"${rule}": use bare "Grep"; paths for Grep are controlled by Read(...) rules`);
  }
  if (tool === 'Task') problems.push(`"${rule}": the subagent tool is called "Agent" in current Claude Code`);
  return problems;
}

function composeRules({ packs = [], includeUser = true, includeProject = true, cwd } = {}) {
  const out = { allow: [], ask: [], deny: [] };
  const add = (src) => {
    for (const k of LISTS) out[k].push(...asList(src[k]));
  };
  add(loadCoreAllow());
  add(loadCoreDeny());
  for (const name of packs) add(loadPack(name));
  if (includeUser) add(loadUserRules());
  if (includeProject) add(loadProjectRules(cwd));

  // Precedence is deny > ask > allow, so drop anything shadowed by deny.
  const deny = Array.from(new Set(out.deny));
  const denySet = new Set(deny);
  const ask = Array.from(new Set(out.ask)).filter((r) => !denySet.has(r));
  const allow = Array.from(new Set(out.allow)).filter((r) => !denySet.has(r));
  return { allow, ask, deny };
}

module.exports = {
  LISTS,
  loadCoreAllow,
  loadCoreDeny,
  availablePacks,
  loadPack,
  loadUserRules,
  loadProjectRules,
  readRulesFile,
  userRulesPath,
  projectRulesPath,
  validateRule,
  composeRules,
};
