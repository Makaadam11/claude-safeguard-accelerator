// csa desktop <dirs...> — set up a guarded filesystem MCP server for Claude Desktop.
//
// Claude Desktop has no hooks for its own chats, so the PreToolUse hook cannot
// protect it. Instead the filesystem server is started through `csa mcp-guard`,
// which applies the same secret-path rules inside the server process.
// Default: print the config snippet. With --write: merge it into
// claude_desktop_config.json (a timestamped backup is kept next to it).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readSettings } = require('../settings/read');
const { atomicWriteJson } = require('../settings/write');
const log = require('../util/logger');

const DEFAULT_NAME = 'filesystem-guarded';
const FILESYSTEM_SERVER = '@modelcontextprotocol/server-filesystem';

function desktopConfigPath() {
  const home = os.homedir();
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return path.join(appData, 'Claude', 'claude_desktop_config.json');
  }
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  }
  return path.join(home, '.config', 'Claude', 'claude_desktop_config.json');
}

// Absolute paths on purpose: a desktop app does not always inherit the PATH
// of your terminal, so "node" or "csa" alone may not be found.
function buildEntry(dirs) {
  const csaBin = path.resolve(__dirname, '..', '..', 'bin', 'csa.js');
  return {
    command: process.execPath,
    args: [csaBin, 'mcp-guard', '--', 'npx', '-y', FILESYSTEM_SERVER, ...dirs.map((d) => path.resolve(d))],
  };
}

// Other entries that start the filesystem server without the guard.
function unguardedServers(mcpServers = {}, ownName) {
  return Object.entries(mcpServers)
    .filter(([name, s]) => {
      if (name === ownName || !s || typeof s !== 'object') return false;
      const cmdline = [s.command, ...(Array.isArray(s.args) ? s.args : [])].join(' ');
      return /server-filesystem/.test(cmdline) && !/mcp-guard/.test(cmdline);
    })
    .map(([name]) => name);
}

function mergeDesktopConfig(existing, name, entry) {
  return { ...existing, mcpServers: { ...(existing.mcpServers || {}), [name]: entry } };
}

async function run(dirs = [], opts = {}) {
  if (!dirs.length) {
    const err = new Error('Give at least one folder Claude Desktop may access: csa desktop <dir> [dir...]');
    err.exitCode = 2;
    throw err;
  }
  const name = opts.name || DEFAULT_NAME;
  const entry = buildEntry(dirs);
  const configPath = opts.config ? path.resolve(opts.config) : desktopConfigPath();

  for (const d of dirs) {
    if (!fs.existsSync(d)) log.warn(`folder does not exist: ${path.resolve(d)}`);
  }

  if (!opts.write) {
    log.header('Add this to claude_desktop_config.json (Claude Desktop: Settings > Developer > Edit Config)');
    process.stdout.write(JSON.stringify({ mcpServers: { [name]: entry } }, null, 2) + '\n');
    log.info(`Or let CSA do it: csa desktop --write ${dirs.join(' ')}`);
    log.info(`Expected config file: ${configPath}`);
    return;
  }

  const { exists, data, raw } = readSettings(configPath);
  let backup = null;
  if (exists) {
    backup = `${configPath}.csa-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    fs.writeFileSync(backup, raw);
  }
  atomicWriteJson(configPath, mergeDesktopConfig(data, name, entry));

  log.success(`Wrote "${name}" to ${configPath}`);
  if (backup) log.info(`Backup of the previous file: ${backup}`);
  const open = unguardedServers(data.mcpServers, name);
  if (open.length) {
    log.warn(`These entries still start a filesystem server WITHOUT the guard: ${open.join(', ')}. Remove them, or the guard can be bypassed.`);
  }
  log.warn('If the built-in "Filesystem" extension is on (Settings > Extensions), turn it off: it is a second, unguarded route to the same files.');
  log.info('Quit Claude Desktop completely and start it again to load the change.');
}

module.exports = { run, buildEntry, desktopConfigPath, mergeDesktopConfig, unguardedServers, DEFAULT_NAME };
