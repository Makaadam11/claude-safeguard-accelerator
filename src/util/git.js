const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const LOCAL_REL = '.claude/settings.local.json';

function isGitRepo(cwd = process.cwd()) {
  const r = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd, encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() === 'true';
}

function localNeedsIgnore(cwd) {
  if (!fs.existsSync(path.join(cwd, LOCAL_REL)) || !isGitRepo(cwd)) return false;
  return spawnSync('git', ['check-ignore', '-q', LOCAL_REL], { cwd }).status !== 0;
}

// settings.local.json is personal. Claude Code git-ignores it when it creates
// the file itself, but not when another tool (like CSA) creates it first.
function localGitignoreWarning(cwd = process.cwd()) {
  return localNeedsIgnore(cwd)
    ? `${LOCAL_REL} is not git-ignored. Add it to .gitignore so personal permissions are not committed.`
    : null;
}

// Append the entry to the project's .gitignore. Returns true if it did.
function ignoreLocalSettings(cwd = process.cwd()) {
  if (!localNeedsIgnore(cwd)) return false;
  const file = path.join(cwd, '.gitignore');
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const sep = current && !current.endsWith('\n') ? '\n' : '';
  fs.writeFileSync(file, `${current}${sep}${LOCAL_REL}\n`, 'utf8');
  return true;
}

module.exports = { isGitRepo, localGitignoreWarning, ignoreLocalSettings };
