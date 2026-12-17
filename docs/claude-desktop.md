# CSA and Claude Desktop

The `PreToolUse` hook is a Claude Code feature. It reads `~/.claude/settings.json`,
so it runs for Claude Code in the terminal, in IDE extensions and in **local**
Code sessions inside the Desktop app. It does not run for:

- ordinary Claude Desktop chats that use MCP servers (for example a filesystem server),
- cloud sessions, which never read your local `~/.claude/settings.json`, even when
  they reach your computer through the Desktop app.

For those, CSA guards the MCP server itself.

## What covers what

| Route to your files                                   | Guard                                   |
| ----------------------------------------------------- | --------------------------------------- |
| Claude Code `Read` / `Edit` / `Write` / `Bash`        | hook (`csa enable`)                     |
| MCP tools called from Claude Code (`mcp__server__tool`) | hook (`csa enable`, matcher covers `mcp__.*`) |
| MCP server configured in Claude Desktop               | `csa mcp-guard` proxy (this page)       |
| Desktop's built-in "Filesystem" extension             | **not covered**: turn it off and use the guarded entry |
| Folders attached to a chat ("Add folder")             | **not covered**: attach only folders without secrets |

## Set up the guarded filesystem server

```bash
# print the config snippet
csa desktop C:\Projects\PROD

# or write it into claude_desktop_config.json (a backup is kept next to it)
csa desktop --write C:\Projects\PROD
```

The entry looks like this:

```json
{
  "mcpServers": {
    "filesystem-guarded": {
      "command": "C:\\Program Files\\nodejs\\node.exe",
      "args": [
        "C:\\path\\to\\claude-safeguard-accelerator\\bin\\csa.js",
        "mcp-guard", "--",
        "npx", "-y", "@modelcontextprotocol/server-filesystem",
        "C:\\Projects\\PROD"
      ]
    }
  }
}
```

Then:

1. Turn off the built-in **Filesystem** extension (Settings > Extensions) and remove
   any other filesystem entry. A second, unguarded server makes the guard pointless.
2. Quit Claude Desktop completely and start it again.
3. Test with a dummy file: create `.env.test` containing `FAKE=123` in an allowed
   folder and ask Claude to read it. The answer must be
   `[CSA] Access to secret-like path is blocked`.

If the config file is not where CSA expects it (Store installs of Claude Desktop keep
it elsewhere), open it from Settings > Developer > Edit Config and pass that path:
`csa desktop --write --config "<path>" <dirs>`.

## Any other MCP server

`csa mcp-guard -- <command> [args...]` works in front of any stdio MCP server. Put it
before the command you already have in the config.

## How it works

MCP over stdio is one JSON-RPC message per line. The proxy sits between the client
and the real server and reads every line from the client. A `tools/call` whose
arguments point at a secret path is answered by the proxy with an error; the real
server never receives it. Everything else passes through unchanged.

Arguments are treated as paths when their name looks like a location (`path`, `paths`,
`source`, `destination`, `file`, `dir`, `uri`, ...). File contents and search text are
not checked.

## What is blocked

`.env` and `.env.*` (not `.env.example` / `.sample` / `.template` / `.dist`),
`config.yaml` / `config.yml` / `config.<name>.yaml` (not `config.example.yaml` and
the other template names), SSH keys, `*.pem`, `*.key`, `*.pfx`, `*.p12`, `.aws`
credentials, `.netrc`, `.npmrc`, `.pypirc`, `.git-credentials`, `secrets.*` and
`credentials.*` data files, `*.tfvars`, `terraform.tfstate`, `kubeconfig`.

Matching is case-insensitive.

## Limits

- Listing and searching still show that a secret file exists. Only reading and
  writing it is blocked.
- The guard matches the path as written. A symlink or junction with a harmless name
  that points at a secret file is not detected.
- A secret pasted into a file with an ordinary name (`notes.txt`) is not detected.
