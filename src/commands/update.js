const https = require('https');
const fs = require('fs');
const pkg = require('../../package.json');
const { installedHookPath, sourceHookPath } = require('../hooks/install');
const { readState, listTargets } = require('../state');
const log = require('../util/logger');

function fetchLatestVersion(timeoutMs = 3000) {
  return new Promise((resolve) => {
    const req = https.get(
      'https://registry.npmjs.org/claude-safeguard-accelerator/latest',
      { headers: { Accept: 'application/json' } },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          resolve(null);
          return;
        }
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (buf += c));
        res.on('end', () => {
          try {
            const data = JSON.parse(buf);
            resolve(typeof data.version === 'string' ? data.version : null);
          } catch (_) {
            resolve(null);
          }
        });
      }
    );
    req.on('error', () => resolve(null));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(null);
    });
  });
}

function compareVersions(a, b) {
  const pa = String(a).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

// Settings applied by an older CSA than the one installed now.
function staleTargets() {
  return listTargets(readState()).filter((t) => t.csaVersion !== pkg.version);
}

async function run() {
  log.header('Claude Safeguard Accelerator — update');
  log.kv('installed', pkg.version);

  const latest = await fetchLatestVersion();
  if (!latest) {
    log.warn('Could not reach the npm registry to check for updates.');
  } else if (compareVersions(latest, pkg.version) <= 0) {
    log.success(`You are on the latest version (${pkg.version}).`);
  } else {
    log.kv('latest', latest);
    log.info('A newer version is available:');
    log.info('  npm i -g claude-safeguard-accelerator@latest');
    log.info('  csa sync        # re-apply the new rules everywhere CSA is enabled');
  }

  // After `npm i -g` the CLI is new but settings files still hold old rules.
  const stale = staleTargets();
  const hookPath = installedHookPath();
  const hookStale =
    fs.existsSync(hookPath) && fs.readFileSync(hookPath, 'utf8') !== fs.readFileSync(sourceHookPath(), 'utf8');
  if (stale.length || hookStale) {
    log.warn(`${stale.length} settings file(s)${hookStale ? ' and the hook script' : ''} still use rules from an older CSA. Run \`csa sync\`.`);
  }
}

module.exports = { run, compareVersions };
