// csa mcp-guard -- <command> [args...]
// Starts an MCP server behind the guard proxy. Used from MCP client configs
// (Claude Desktop's claude_desktop_config.json); see `csa desktop`.
const { runProxy } = require('../mcp/guard-proxy');

async function run(command, args = []) {
  if (!command) {
    const err = new Error('Usage: csa mcp-guard -- <command> [args...]');
    err.exitCode = 2;
    throw err;
  }
  const code = await runProxy(command, args);
  process.exit(code);
}

module.exports = { run };
