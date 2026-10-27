// ~/.claude/csa/state.json remembers, for every settings file CSA manages,
// which packs were chosen and exactly which rules CSA added. That lets
// `sync` re-apply after an upgrade and `disable` remove only CSA's rules.
const fs = require('fs');
const path = require('path');
const { csaHome, ensureDir } = require('./settings/paths');
const { atomicWriteJson } = require('./settings/write');

function statePath() {
  return path.join(csaHome(), 'state.json');
}

function readState() {
  const p = statePath();
  const empty = { version: 1, targets: {} };
  if (!fs.existsSync(p)) return empty;
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!data || typeof data.targets !== 'object' || data.targets === null) return empty;
    return data;
  } catch (_) {
    return empty;
  }
}

function writeState(state) {
  ensureDir(csaHome());
  atomicWriteJson(statePath(), state);
}

// Windows paths are case-insensitive; normalize so one file has one key.
function keyFor(filePath) {
  const abs = path.resolve(filePath);
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

function getTarget(state, filePath) {
  return state.targets[keyFor(filePath)] || null;
}

function setTarget(state, filePath, entry) {
  state.targets[keyFor(filePath)] = { ...entry, path: path.resolve(filePath) };
}

function removeTarget(state, filePath) {
  delete state.targets[keyFor(filePath)];
}

function listTargets(state) {
  return Object.values(state.targets);
}

module.exports = { statePath, readState, writeState, getTarget, setTarget, removeTarget, listTargets };
