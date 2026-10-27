const fs = require('fs');
const { composeRules, availablePacks, loadPack } = require('../rules');
const { globalSettingsPath, localSettingsPath } = require('../settings/paths');
const { readSettings } = require('../settings/read');
const { isCsaHookEntry } = require('../settings/merge');
const log = require('../util/logger');

function packsFrom(opts) {
  return opts.pack ? opts.pack.split(',').map((s) => s.trim()).filter(Boolean) : [];
}

function listRules(kind, opts) {
  const rules = composeRules({ packs: packsFrom(opts) });
  log.header(`${kind[0].toUpperCase()}${kind.slice(1)}-list (${rules[kind].length})`);
  rules[kind].forEach((r) => process.stdout.write(r + '\n'));
}

function listPacks() {
  log.header('Available packs');
  for (const name of availablePacks()) {
    const p = loadPack(name);
    const counts = ['allow', 'ask', 'deny'].map((k) => `${(p[k] || []).length} ${k}`).join(', ');
    process.stdout.write(`  ${log.pc.bold(name.padEnd(10))} ${p.description || ''} ${log.pc.dim(`(${counts})`)}\n`);
  }
  log.info('Add to this project: `csa pack add <name>`. Suggestions for this folder: `csa init`.');
}

function listHooksFor(label, filePath) {
  if (!fs.existsSync(filePath)) return;
  const { data } = readSettings(filePath);
  const pre = (data.hooks && data.hooks.PreToolUse) || [];
  log.header(`${label} PreToolUse (${pre.length})`);
  pre.forEach((h, i) => {
    log.kv(`#${i}${isCsaHookEntry(h) ? ' [CSA]' : ''}`, `matcher=${h.matcher || '(any)'}`);
    (h.hooks || []).forEach((hh) => {
      log.kv('  type', hh.type || '');
      log.kv('  command', hh.command || '');
    });
  });
}

async function run(target, opts = {}) {
  switch (target) {
    case 'allow':
    case 'ask':
    case 'deny':
      return listRules(target, opts);
    case 'packs':
      return listPacks();
    case 'hooks':
      listHooksFor('global', globalSettingsPath());
      listHooksFor('local', localSettingsPath());
      return;
    default: {
      const err = new Error(`Unknown list target: ${target}. Use: allow | ask | deny | packs | hooks`);
      err.code = 'CSA_BAD_ARG';
      throw err;
    }
  }
}

module.exports = { run };
