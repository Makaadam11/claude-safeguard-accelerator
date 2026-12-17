# Changelog

## 0.3.0 — 2026-12-17

After upgrading, run `csa sync` once so the hook also checks MCP tools.

### New

- `csa mcp-guard -- <command>`: runs an MCP server behind the CSA path guard, for
  clients that don't run Claude Code hooks (Claude Desktop).
- `csa desktop [dirs...]`: prints, or with `--write` merges, a guarded filesystem
  server entry for `claude_desktop_config.json`. See `docs/claude-desktop.md`.
- The hook now checks MCP tool calls (`mcp__<server>__<tool>`) for secret and system paths.
- More secret files denied: `config.yaml` / `config.*.yml` (templates such as
  `config.example.yaml` stay readable), `*.pfx`, `*.p12`, `*.tfvars`, `terraform.tfstate`,
  `kubeconfig`, `.kube/config`, `secrets.{yaml,yml,json}`, `credentials.json`.
- `csa doctor` flags a hook matcher that does not cover MCP tools.

### Fixed

- Path checks are case-insensitive and ignore trailing dots and spaces, so `.ENV` and
  `.env.` no longer slip past on Windows and macOS.

## 0.2.1 — 2026-12-07

Docs only, no behaviour changes.

- README restructured: shorter intro, comparison table, real hook output, pack table, FAQ.

## 0.2.0 — 2026-10-27

After upgrading, run `csa sync` once to migrate settings written by 0.1.x.

### New

- `csa init`: detects the project stack, suggests packs, and lists config gotchas
  (renamed config files, changed formats, conflicting duplicates). `--apply` enables
  the packs for the project, `--claude-md` writes the facts into a managed block in CLAUDE.md.
- `csa pack add|remove <names>`: change packs without retyping the whole set.
- `csa rules add|remove|list|path`: manage your own allow / ask / deny rules, validated
  and applied right away. Project rules live in `./.claude/csa.json`.
- `csa sync`: re-apply current rules and hook everywhere CSA is enabled (run after upgrading).
- `csa doctor --fix`: detects settings in an outdated format and repairs them.
- New packs: `rust`, `go`, `dotnet`, `java`, `cpp`, `ruby`, `php`, and game engines
  `godot`, `unity`, `unreal`. Packs can now ship `ask` rules.
- Hook "ask" verdict: forces a permission prompt for allow-listed commands used in risky
  ways (`find -delete/-exec`, `awk system()`, `sed -n -i`, `env`/`printenv`, Bash access to `.env` and keys).
- `.claude/settings.local.json` is added to `.gitignore` when CSA creates it.

### Fixed

- The hook only ran for `Bash`, so the `.env` / SSH key / system-path protection for
  Read, Write and Edit never ran. The matcher now covers `Bash|Read|Write|Edit|MultiEdit|NotebookEdit`.
- Hook `timeout` was `5000`; Claude Code reads it in seconds (83 minutes). Now `10`.
- `Write(...)`, `Grep(**)` and `Glob(**)` rules are never matched by Claude Code. Replaced
  with `Edit(...)` deny rules and bare `Grep` / `Glob` / `Write`. `Task` is now `Agent`.
- Running `csa enable` twice made `csa disable` restore the first CSA-modified file
  instead of the original. CSA now records what it added and removes exactly that.
- `csa disable` deleted the shared hook script even when other projects still used it.
- Deny rules in `~/.claude/csa/rules.user.json` were silently ignored.
- `.env.example` / `.env.sample` / `.env.template` were blocked as secrets.
- The hook could exit before its message was flushed to a pipe.
- `csa update` said "newer version available" when the local version was newer.
- The custom `__csa` key is no longer written into hook entries (it is not part of the
  Claude Code settings schema); CSA finds its hook by command path.

### Changed

- `csa enable` with different packs replaces CSA's previous rules instead of piling them up.
- `csa disable` keeps rules you added by hand. Use `--restore` for the old byte-for-byte restore,
  `--all` to disable in every project.
- `Bash(env)` removed from core allow (prints API keys).
