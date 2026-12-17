/*
 * Claude Safeguard Accelerator — MCP guard proxy.
 *
 * Why this exists: the PreToolUse hook only runs inside Claude Code. Claude
 * Desktop chats (and cloud sessions that reach this machine through the
 * Desktop app) call MCP servers directly, so no hook ever sees those calls.
 * The proxy puts the same rules INSIDE the server process instead:
 *
 *   Claude Desktop  <-- stdio -->  csa mcp-guard  <-- stdio -->  real MCP server
 *
 * MCP over stdio is one JSON-RPC message per line. Every line from the client
 * is parsed; a `tools/call` whose arguments point at a secret path is answered
 * here with an error and never reaches the real server. Everything else is
 * passed through untouched.
 *
 * stdout carries the protocol, so this file must never console.log.
 */
'use strict';

const { spawn } = require('child_process');
const readline = require('readline');
const { evaluate, recordStat } = require('../hooks/pretool-guard');

// Returns a JSON-RPC response when the call must be blocked, otherwise null.
function checkMessage(msg, { record = true } = {}) {
  if (!msg || typeof msg !== 'object' || msg.method !== 'tools/call') return null;
  const params = msg.params || {};
  const verdict = evaluate({
    tool_name: `mcp__guard__${params.name || ''}`,
    tool_input: params.arguments || {},
  });
  if (verdict.decision !== 'block') return null;
  if (record) recordStat('hookBlock', verdict.key || 'MCP:unknown');
  // A notification (no id) gets no reply; it is simply dropped.
  if (msg.id === undefined || msg.id === null) return { drop: true };
  // A tool-level error (isError) is shown to the model as the tool's result,
  // so it can tell the user why instead of seeing a protocol failure.
  return {
    jsonrpc: '2.0',
    id: msg.id,
    result: { content: [{ type: 'text', text: verdict.reason }], isError: true },
  };
}

// Decide what to do with one line from the client.
// -> { forward: string|null, replies: object[] }
function handleClientLine(line, opts) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch (_) {
    return { forward: line, replies: [] }; // not ours to judge
  }

  if (Array.isArray(msg)) {
    // JSON-RPC batch: block per item, forward the rest.
    const keep = [];
    const replies = [];
    for (const m of msg) {
      const r = checkMessage(m, opts);
      if (!r) keep.push(m);
      else if (!r.drop) replies.push(r);
    }
    if (replies.length === 0 && keep.length === msg.length) return { forward: line, replies: [] };
    return { forward: keep.length ? JSON.stringify(keep) : null, replies };
  }

  const r = checkMessage(msg, opts);
  if (!r) return { forward: line, replies: [] };
  return { forward: null, replies: r.drop ? [] : [r] };
}

function spawnServer(command, args) {
  const stdio = ['pipe', 'pipe', 'inherit'];
  if (process.platform === 'win32') {
    // npx / uvx are .cmd shims on Windows and only start through a shell.
    const quote = (s) => (/[\s&|<>^()]/.test(s) ? `"${s}"` : s);
    return spawn([command, ...args].map(quote).join(' '), { shell: true, stdio, windowsHide: true });
  }
  return spawn(command, args, { stdio });
}

/**
 * Run `command args...` as the real MCP server and guard its tool calls.
 * Resolves with the server's exit code.
 */
function runProxy(command, args = [], io = {}) {
  const input = io.input || process.stdin;
  const output = io.output || process.stdout;

  return new Promise((resolve) => {
    const child = spawnServer(command, args);
    let done = false;
    const finish = (code) => {
      if (done) return;
      done = true;
      resolve(code);
    };

    child.on('error', (e) => {
      process.stderr.write(`[CSA] could not start MCP server "${command}": ${e.message}\n`);
      finish(1);
    });
    child.on('exit', (code) => finish(code == null ? 1 : code));
    child.stdin.on('error', () => {}); // server went away mid-write

    // Whole lines only in both directions, so a blocked-call reply can never
    // land in the middle of a message the server is still writing.
    const fromServer = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    fromServer.on('line', (line) => output.write(line + '\n'));

    const fromClient = readline.createInterface({ input, crlfDelay: Infinity });
    fromClient.on('line', (line) => {
      if (!line.trim()) return;
      const { forward, replies } = handleClientLine(line);
      if (forward !== null && child.stdin.writable) child.stdin.write(forward + '\n');
      for (const r of replies) output.write(JSON.stringify(r) + '\n');
    });
    fromClient.on('close', () => child.stdin.end());

    for (const sig of ['SIGINT', 'SIGTERM']) {
      process.on(sig, () => child.kill(sig));
    }
  });
}

module.exports = { runProxy, handleClientLine, checkMessage };
