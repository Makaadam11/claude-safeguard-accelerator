// csa rules add|remove|list|path — edit your own rules without hand-editing JSON.
// Personal rules go to ~/.claude/csa/rules.user.json (all projects);
// --project rules go to ./.claude/csa.json (this project, safe to commit).
const fs = require('fs');
const path = require('path');
const {
  userRulesPath,
  projectRulesPath,
  readRulesFile,
  validateRule,
  LISTS,
} = require('../rules');
const { atomicWriteJson } = require('../settings/write');
const { syncAll } = require('./sync');
const log = require('../util/logger');

function listName(opts) {
  if (opts.deny) return 'deny';
  if (opts.ask) return 'ask';
  return 'allow';
}

function fileFor(opts) {
  return opts.project ? projectRulesPath() : userRulesPath();
}

function applyChanges(opts) {
  if (opts.sync === false) {
    log.info('Not applied yet. Run `csa sync` when ready.');
    return;
  }
  // Project rules only affect this project's local settings file.
  const norm = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const here = norm(path.join(process.cwd(), '.claude', 'settings.local.json'));
  const filter = opts.project ? (t) => norm(t.path) === here : null;
  const results = syncAll({ filter, quiet: true });
  if (results.length) log.success(`applied to ${results.length} settings file(s)`);
  else log.info('Saved. CSA is not enabled here yet, so run `csa enable` to apply.');
}

function add(rules, opts) {
  const file = fileFor(opts);
  const list = listName(opts);
  const problems = rules.flatMap(validateRule);
  if (problems.length && !opts.force) {
    problems.forEach((p) => log.error(p));
    const err = new Error('Rule not saved. Fix it, or pass --force to save anyway.');
    err.exitCode = 1;
    throw err;
  }
  problems.forEach((p) => log.warn(p));

  const data = readRulesFile(file);
  for (const r of rules) {
    // A rule lives in one list only; moving it is the common intent.
    for (const k of LISTS) data[k] = data[k].filter((x) => x !== r);
    data[list].push(r);
  }
  atomicWriteJson(file, data);
  log.success(`${list}: added ${rules.length} rule(s) to ${file}`);
  applyChanges(opts);
}

function remove(rules, opts) {
  const file = fileFor(opts);
  if (!fs.existsSync(file)) {
    log.warn(`No rules file at ${file}`);
    return;
  }
  const data = readRulesFile(file);
  let removed = 0;
  for (const k of LISTS) {
    const before = data[k].length;
    data[k] = data[k].filter((x) => !rules.includes(x));
    removed += before - data[k].length;
  }
  atomicWriteJson(file, data);
  if (removed === 0) {
    log.warn('None of those rules were in your custom rules. Built-in rules come from packs: use `csa pack remove`.');
  } else {
    log.success(`removed ${removed} rule(s) from ${file}`);
  }
  applyChanges(opts);
}

function list() {
  for (const [label, file] of [['personal', userRulesPath()], ['project', projectRulesPath()]]) {
    log.header(`${label} rules — ${file}`);
    if (!fs.existsSync(file)) {
      log.kv('(none)', '');
      continue;
    }
    const data = readRulesFile(file);
    let n = 0;
    for (const k of LISTS) {
      for (const r of data[k]) {
        log.kv(k, r);
        n++;
      }
    }
    if (n === 0) log.kv('(empty)', '');
  }
}

async function run(action, rules = [], opts = {}) {
  switch (action) {
    case 'add':
    case 'remove':
      if (!rules.length) {
        const err = new Error(`Usage: csa rules ${action} "<Rule>" [more rules]`);
        err.exitCode = 1;
        throw err;
      }
      return action === 'add' ? add(rules, opts) : remove(rules, opts);
    case 'list':
    case undefined:
      return list();
    case 'path':
      process.stdout.write(fileFor(opts) + '\n');
      return;
    default: {
      const err = new Error(`Unknown rules action: ${action}. Use add | remove | list | path`);
      err.exitCode = 1;
      throw err;
    }
  }
}

module.exports = { run };
