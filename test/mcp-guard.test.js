const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { handleClientLine } = require('../src/mcp/guard-proxy');
const { buildEntry, mergeDesktopConfig, unguardedServers } = require('../src/commands/desktop');
const { HOOK_MATCHER } = require('../src/settings/merge');

const CSA = path.join(__dirname, '..', 'bin', 'csa.js');

// A tiny stand-in MCP server: answers every request with the tool name it saw
// and appends each line it receives to a log file.
const FAKE_SERVER = `
const fs = require('fs');
const rl = require('readline').createInterface({ input: process.stdin });
rl.on('line', (line) => {
  fs.appendFileSync(process.argv[2], line + '\\n');
  const m = JSON.parse(line);
  if (m.id === undefined) return;
  const name = (m.params && m.params.name) || m.method;
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'SERVED ' + name }] } }) + '\\n');
});
`;

function call(id, name, args) {
  return JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
}

// Send lines through `csa mcp-guard`, collect one reply per request id.
function throughProxy(lines) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'csa-mcp-'));
  const serverFile = path.join(tmp, 'server.js');
  const seenFile = path.join(tmp, 'seen.log');
  fs.writeFileSync(serverFile, FAKE_SERVER);
  fs.writeFileSync(seenFile, '');
  const expected = lines.filter((l) => JSON.parse(l).id !== undefined).length;

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CSA, 'mcp-guard', '--', process.execPath, serverFile, seenFile], {
      env: { ...process.env, HOME: tmp, USERPROFILE: tmp },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const replies = [];
    let buf = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`timeout, got ${replies.length}/${expected} replies`));
    }, 8000);
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        replies.push(JSON.parse(buf.slice(0, i)));
        buf = buf.slice(i + 1);
      }
      if (replies.length >= expected) child.stdin.end();
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, replies, seen: fs.readFileSync(seenFile, 'utf8') });
    });
    for (const l of lines) child.stdin.write(l + '\n');
  });
}

test('proxy blocks a secret read and the real server never sees it', async () => {
  const { code, replies, seen } = await throughProxy([
    call(1, 'read_text_file', { path: 'C:\\Projects\\PROD\\api-handler\\.env' }),
    call(2, 'read_text_file', { path: 'C:\\Projects\\PROD\\api-handler\\README.md' }),
    call(3, 'read_multiple_files', { paths: ['/p/a.md', '/p/config.yaml'] }),
  ]);
  assert.equal(code, 0);
  const byId = Object.fromEntries(replies.map((r) => [r.id, r]));
  assert.equal(byId[1].result.isError, true);
  assert.match(byId[1].result.content[0].text, /\[CSA\].*\.env/);
  assert.equal(byId[2].result.content[0].text, 'SERVED read_text_file');
  assert.equal(byId[3].result.isError, true);
  assert.ok(!seen.includes('.env'), 'blocked call must not reach the server');
  assert.ok(!seen.includes('config.yaml'));
  assert.ok(seen.includes('README.md'));
});

test('proxy passes non tool-call traffic through untouched', async () => {
  const init = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { rootUri: 'file:///p/.env' } });
  const { replies, seen } = await throughProxy([init]);
  assert.equal(replies[0].result.content[0].text, 'SERVED initialize');
  assert.ok(seen.includes('initialize'));
});

test('handleClientLine: unparseable lines are forwarded as they are', () => {
  assert.deepEqual(handleClientLine('not json', { record: false }), { forward: 'not json', replies: [] });
});

test('handleClientLine: batch keeps allowed calls, answers blocked ones', () => {
  const batch = JSON.stringify([
    JSON.parse(call(1, 'read_file', { path: '/p/.env' })),
    JSON.parse(call(2, 'read_file', { path: '/p/a.md' })),
  ]);
  // record: false keeps the test from writing to the real ~/.claude/csa/stats.json
  const r = handleClientLine(batch, { record: false });
  assert.equal(JSON.parse(r.forward).length, 1);
  assert.equal(JSON.parse(r.forward)[0].id, 2);
  assert.equal(r.replies[0].id, 1);
});

test('desktop entry runs the filesystem server behind mcp-guard', () => {
  const e = buildEntry(['some/dir']);
  assert.equal(e.command, process.execPath);
  assert.ok(path.isAbsolute(e.args[0]) && e.args[0].endsWith(path.join('bin', 'csa.js')));
  assert.deepEqual(e.args.slice(1, 6), ['mcp-guard', '--', 'npx', '-y', '@modelcontextprotocol/server-filesystem']);
  assert.equal(e.args[6], path.resolve('some/dir'));
});

test('desktop config merge keeps other servers and settings', () => {
  const before = { theme: 'dark', mcpServers: { other: { command: 'x' } } };
  const after = mergeDesktopConfig(before, 'filesystem-guarded', { command: 'node', args: [] });
  assert.equal(after.theme, 'dark');
  assert.deepEqual(Object.keys(after.mcpServers).sort(), ['filesystem-guarded', 'other']);
  assert.deepEqual(before.mcpServers, { other: { command: 'x' } }, 'input not mutated');
});

test('unguarded filesystem servers are reported', () => {
  const servers = {
    fs: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:/p'] },
    guarded: { command: 'node', args: ['csa.js', 'mcp-guard', '--', 'npx', '@modelcontextprotocol/server-filesystem'] },
    other: { command: 'uvx', args: ['something'] },
  };
  assert.deepEqual(unguardedServers(servers, 'filesystem-guarded'), ['fs']);
});

test('hook matcher covers the file tools and every MCP tool, as whole names', () => {
  const re = new RegExp(HOOK_MATCHER);
  for (const t of ['Bash', 'Read', 'Edit', 'MultiEdit', 'mcp__Filesystem__read_text_file']) assert.ok(re.test(t), t);
  for (const t of ['Grep', 'WebFetch', 'ReadSomething']) assert.ok(!re.test(t), t);
});
