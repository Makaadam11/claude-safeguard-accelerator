# Claude Safeguard Accelerator (CSA)

[![CI](https://github.com/Makaadam11/claude-safeguard-accelerator/actions/workflows/ci.yml/badge.svg)](https://github.com/Makaadam11/claude-safeguard-accelerator/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/claude-safeguard-accelerator.svg)](https://www.npmjs.com/package/claude-safeguard-accelerator)
[![npm downloads](https://img.shields.io/npm/dm/claude-safeguard-accelerator.svg)](https://www.npmjs.com/package/claude-safeguard-accelerator)
[![node](https://img.shields.io/node/v/claude-safeguard-accelerator.svg)](https://nodejs.org)
[![license](https://img.shields.io/npm/l/claude-safeguard-accelerator.svg)](./LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/Makaadam11/claude-safeguard-accelerator.svg?style=social)](https://github.com/Makaadam11/claude-safeguard-accelerator)

A zero-config Node module that accelerates your Claude Code workflow by
auto-approving a **curated allow-list** of safe commands while **hard-denying
dangerous ones** — drastically reducing permission prompts without opening
the door to destructive actions.

CSA writes to both the **global** `~/.claude/settings.json` and the
**project-local** `.claude/settings.local.json`, backs up whatever was there
before, installs a `PreToolUse` hook as a second line of defense, and lets
you cleanly `disable` to restore the original state.

New in 0.2: `csa init` detects your project's stack (Node, Python, Rust, Go, .NET,
Godot, Unity, Unreal, …), suggests rule packs, and flags config files whose name or
format changed between tool versions — the kind of thing an AI with older training
data gets wrong.

---

## Status

Early preview (`0.x`). API and rule-pack format may change between minor versions.
Bug reports very welcome — open an issue at
https://github.com/Makaadam11/claude-safeguard-accelerator/issues.

> **Upgrading from 0.1.x?** Run `npm i -g claude-safeguard-accelerator@latest`
> and then `csa sync`. Settings written by 0.1.x had the hook only on `Bash`
> (so `.env` / system-path protection for Read/Write/Edit never ran) and a hook
> timeout in milliseconds. `csa sync` migrates them in place. See [CHANGELOG](./CHANGELOG.md).

---

## Goals

| Goal                      | Why                                                              |
| ------------------------- | ---------------------------------------------------------------- |
| Fewer permission prompts  | Dev velocity — Claude stops blocking on every `ls`, `git status` |
| Never auto-approve danger | `rm -rf`, force-push, secret exfiltration stay manual (or denied)|
| Fits the project          | `csa init` detects the stack (Node, Python, Godot, Unity, …)     |
| Easy to change            | `csa pack add`, `csa rules add` — no hand-editing JSON           |
| Survives upgrades         | `csa sync` re-applies rules; `csa doctor` spots outdated format  |
| Reversible                | `csa disable` removes only what CSA added                        |
| Layered defense           | `permissions` lists + `PreToolUse` hook (regex on raw command)   |

---

## Install

```bash
# Global CLI (recommended)
npm install -g claude-safeguard-accelerator

# Or run without install
npx claude-safeguard-accelerator init
```

Node >= 18 required.

---

## Quick start

```bash
# In a new (or existing) project:
csa init                     # detected stack, suggested packs, config gotchas
csa init --apply --claude-md # enable those packs here + save project facts to CLAUDE.md

# Or the classic way: safe defaults everywhere
csa enable
```

Example for a Godot 4 C# game:

```
$ csa init
Suggested packs
  dotnet             found Game/Game.csproj
  git                found .git
  godot              found project.godot

Project facts
→ Godot 4.3 project (config_version=5). Use Godot 4 / GDScript 2.0: @export, @onready,
  await, CharacterBody2D/3D ... Not Godot 3 (export var, onready, yield, KinematicBody).
→ Godot: .godot/ is a generated cache and *.import / *.uid files are engine-managed.
```

---

## CLI

```
csa init                Detect the project stack, suggest packs, list config gotchas
    --apply             ...and enable CSA in this project with those packs
    --claude-md         ...and write the project facts into CLAUDE.md (managed block)
    --edits             with --apply: also auto-approve file edits + mutating git

csa enable              Apply safeguards to global + project settings (backs up first).
                        By default includes the `git` read-only pack.
    --global | --local  Only one of the two settings files
    --pack a,b          Use these packs INSTEAD of the git default
    --edits             Also auto-approve Write/Edit/NotebookEdit + mutating git
    --no-git            Skip the default git pack

csa pack add <names>    Add packs to this project (or --global)
csa pack remove <names> Remove packs

csa rules add "<Rule>"  Add your own rule, applied right away
    --ask | --deny      Put it in the ask (always prompt) or deny list
    --project           Store in ./.claude/csa.json (this project, can be committed)
csa rules remove "<Rule>"
csa rules list          Show your personal + project rules
csa rules path          Print the rules file path

csa sync                Re-apply current rules + hook everywhere CSA is enabled
    --dry-run           Show what would change
csa disable             Remove CSA's rules + hook; your own edits stay
    --all               In every project CSA manages
    --restore           Byte-for-byte restore of the pre-CSA backup instead
csa status              Is CSA active, which packs, which files
csa doctor [--fix]      Check settings against what current Claude Code expects
csa update              Check npm for a newer CSA and whether you need `csa sync`
csa stats               Hook block / ask counters
csa list allow|ask|deny|packs|hooks
csa diff                Diff current settings vs. latest backup
```

Exit codes: `0` success, `1` user error, `2` settings/file error, `3` validation failure.

### Quick recipes

```bash
# Safe defaults (reads + git read-only)
csa enable

# This project is a Unity game: add C# tooling + Unity guard rails
csa pack add dotnet,unity

# Let Claude freely edit files and run mutating git (still blocks secrets/system paths)
csa enable --edits

# Always ask before pushing, in every project
csa rules add --ask "Bash(git push:*)"

# Never let Claude touch generated assets in this project (commit .claude/csa.json for the team)
csa rules add --deny --project "Edit(assets/generated/**)"

# After upgrading CSA
npm i -g claude-safeguard-accelerator@latest && csa sync
```

---

## Project detection (`csa init`)

`csa init` looks at the folder and reports three things:

1. **Packs** that match the stack, found via marker files such as `package.json`,
   `Cargo.toml`, `project.godot`, `*.csproj`, `ProjectSettings/ProjectVersion.txt`, `*.uproject`.
2. **Project facts** Claude should know before it edits anything: package manager
   (from the lockfile), ESLint flat vs. legacy config, Tailwind v4 CSS config,
   Docker Compose v2 file name, uv/Poetry, Godot 3 vs. 4 syntax, Unity version /
   Input System / render pipeline, Unreal engine version.
3. **Config conflicts** where a tool renamed its config file or changed format, and
   an AI trained on older docs tends to edit the wrong file:
   `.eslintrc*` ignored by ESLint 9, `tailwind.config.js` unused in Tailwind 4,
   `docker-compose.yml` shadowed by `compose.yaml`, several lockfiles, two Vite / Jest /
   Prettier / Next / Babel / PostCSS configs, `build.gradle` + `build.gradle.kts`, and more.

With `--claude-md` the facts and conflicts go into a managed block in `CLAUDE.md`
(between `<!-- csa:project-notes:start -->` and `end` markers), so Claude reads them
every session. Your own text in `CLAUDE.md` is never touched; re-running replaces
only that block.

---

## How it works

### 1. Target files

| File                               | Scope                       |
| ---------------------------------- | --------------------------- |
| `~/.claude/settings.json`          | All projects, all sessions  |
| `./.claude/settings.local.json`    | Current project, git-ignored|

CSA never writes to `./.claude/settings.json` (the shared, committed file).
When CSA creates `settings.local.json` in a git repo, it adds it to `.gitignore`.

### 2. State and backups

CSA records what it changed in `~/.claude/csa/state.json`: for each settings file,
the packs and the exact rules it added. That is how `sync` replaces old rules
cleanly and how `disable` removes only CSA's rules.

Before CSA first touches a file it also writes a timestamped backup:

```
~/.claude/csa/backups/<timestamp>/
  ├── global.json | local.json   # pre-CSA copy
  └── manifest.json              # {version, createdAt, targets, checksums}
```

`csa disable --restore` puts that pre-CSA copy back byte-for-byte (checksum-verified).

### 3. Merge strategy

- `allow[]`, `ask[]`: union of existing + CSA rules, de-duplicated
- `deny[]`: CSA deny-list prepended. Precedence in Claude Code is deny > ask > allow,
  so an allow/ask rule that is also denied is dropped.
- `defaultMode` and every other key (`env`, `model`, other hooks, …): untouched
- `hooks.PreToolUse`: one CSA entry, recognised by its command path
  (`…/csa/hooks/pretool-guard.js`), replaced on every apply

### 4. Allow-list (excerpt)

**Core** is read-only / informational:

```jsonc
"allow": [
  "Bash(ls:*)", "Bash(pwd)", "Bash(cat:*)", "Bash(head:*)", "Bash(tail:*)",
  "Bash(wc:*)", "Bash(stat:*)", "Bash(which:*)", "Bash(echo:*)", "Bash(jq:*)",
  "Bash(find . -name:*)", "Bash(diff:*)", "Bash(grep:*)",
  "Read(**)", "Grep", "Glob", "TodoWrite", "Agent"
]
```

Full list: `csa list allow` (or `csa list packs`).

### 5. Deny-list (excerpt)

```jsonc
"deny": [
  "Bash(rm -rf:*)", "Bash(sudo:*)", "Bash(chmod 777:*)",
  "Bash(git push --force:*)", "Bash(git reset --hard:*)", "Bash(git clean -fd:*)",
  "Bash(git commit --no-verify:*)", "Bash(npm publish:*)",
  "Bash(aws:*)", "Bash(gcloud:*)", "Bash(kubectl delete:*)",
  "Read(**/.env)", "Read(**/.ssh/**)", "Edit(**/.env)", "Edit(**/.ssh/**)"
]
```

> **Rule syntax notes** (checked by `csa rules add` and `csa doctor`):
> Claude Code never matches `Write(path)`, `Glob(path)` or `NotebookEdit(path)` rules.
> `Edit(path)` rules cover writes, and `Read(path)` rules cover Grep/Glob. The `:*`
> wildcard only works at the end of a pattern. Shell expansion (`$HOME`, `~`, `$(...)`)
> happens before the permission layer, which is why the hook below exists.

### 6. PreToolUse hook — defense in depth

```jsonc
"hooks": {
  "PreToolUse": [
    {
      "matcher": "Bash|Read|Write|Edit|MultiEdit|NotebookEdit",
      "hooks": [
        { "type": "command", "command": "node \"<home>/.claude/csa/hooks/pretool-guard.js\"", "timeout": 10 }
      ]
    }
  ]
}
```

The hook reads the pending tool call on stdin and returns one of three verdicts:

| Verdict | How | Examples |
| ------- | --- | -------- |
| **block** | exit `2`, reason on stderr | recursive force-remove of `~` or `/`, `$(echo rm) -rf /`, `curl … \| sh`, `sudo`, force-push, `--no-verify`, `git reset --hard`, `mkfs`, `dd of=/dev/…`, fork bomb, `npm publish`, cloud CLI writes, `kubectl delete`; Read/Write/Edit of `.env`, `id_rsa`, `.ssh/`, `*.pem`, `.npmrc`; Write/Edit of `/etc`, `C:\Windows`, `~/.bashrc` |
| **ask** | exit `0` + `permissionDecision: "ask"` | allow-listed prefixes used in risky ways: `find … -delete/-exec`, `awk` with `system()`, `sed -n … -i`, `env` / `printenv` (dumps API keys), `cat .env` and other Bash access to secret files |
| **allow** | exit `0`, no output | everything else (normal permission rules still apply) |

`.env.example`, `.env.sample`, `.env.template` and `.env.dist` are treated as normal files.

The hook is self-contained (no imports from the package), so it keeps working
even if the npm package is removed.

### 7. Stats

`csa stats` shows what the hook did. Allow/deny hits of Claude Code's own
permission layer are not visible to a PreToolUse hook and are not counted.

```jsonc
{
  "version": 1,
  "enabledAt": "2026-10-27T15:30:14Z",
  "counts": {
    "allow": {}, "deny": {},                     // reserved
    "hookBlock": { "Bash:rm-rf-root": 6 },
    "hookAsk":   { "Bash:find-mutating": 2 }
  },
  "recent": [ { "ts": "...", "verdict": "hookBlock", "key": "..." } ]  // last 500
}
```

---

## Rule packs

```
src/rules/
  core-allow.json   always on: read-only shell, Read, Grep, Glob, Agent
  core-deny.json    always on: destructive commands, secrets
  packs/
    git.json        read-only git (default on; --no-git to skip)
    git-write.json  add/commit/pull/checkout (opt-in; included by --edits)
    edits.json      Write/Edit/NotebookEdit (opt-in; --edits)
    node.json       npm/pnpm/yarn/bun/deno: test, lint, build, tsc --noEmit
    python.json     pip/uv/poetry: pytest, ruff, mypy
    docker.json     read-only docker / compose
    rust.json       cargo check/build/test/clippy (deny publish)
    go.json         go build/test/vet
    dotnet.json     dotnet build/test/restore (deny nuget push)
    java.json       maven / gradle build + test (deny deploy/publish)
    cpp.json        cmake, ctest, ninja, selected make targets
    ruby.json       bundler, rspec, rubocop
    php.json        composer, phpunit, phpstan
    godot.json      headless checks, GUT, gdlint; ASK before editing .godot/, *.import, *.uid
    unity.json      ASK before editing *.meta, ProjectSettings/, Library/
    unreal.json     ASK before editing Binaries/, Intermediate/, Saved/, *.uasset
```

Each pack can carry `allow`, `ask` and `deny` lists plus a `detect` block used by `csa init`.

Your own rules use the same `{allow, ask, deny}` format (JSONC allowed):

| File | Applies to |
| ---- | ---------- |
| `~/.claude/csa/rules.user.json` | every settings file CSA manages |
| `./.claude/csa.json` | this project's `settings.local.json` (commit it to share with the team) |

Edit them with `csa rules add/remove` (validates syntax and applies immediately), or by
hand followed by `csa sync`. A deny rule always wins over allow/ask.

---

## Safety invariants

- **Atomic writes**: always `write(tmp) && rename(tmp, final)`.
- **Deny wins**: no rule ends up in both `allow` and `deny`.
- **Surgical removal**: `disable` and `sync` remove only rules CSA recorded as added;
  rules you added by hand stay.
- **Shared hook stays while used**: `disable` in one project keeps the hook script if
  other projects still reference it.
- **Backups are append-only**: never deleted by CSA.
- **No network calls** except `csa update` (version check only).

---

## Testing

- Unit: merge, rule validation, hook verdicts (block / ask / allow).
- Lifecycle: throwaway `$HOME` + project; enable twice then disable restores the original,
  user edits survive disable, 0.1.x settings migrate on `sync`, pack/rules commands.
- Detection: fixture projects for Godot 3/4, Unity, Node (ESLint 9, Tailwind 4, lockfiles), Rust/Go/Python.
- Adversarial hook fixtures: obfuscated `rm`, `$(echo rm) -rf`, base64-piped-to-bash, etc.

### End-to-end test project

A dedicated sandbox repo is used for manual and automated end-to-end runs of CSA
against a realistic project layout:

- **csa-test-project**: https://github.com/Makaadam11/csa-test-project

It contains curated payloads (safe + dangerous command samples) used to verify
that `csa enable` produces the expected allow/deny/hook-block behavior in a
fresh Claude Code session.

---

## Non-goals

- Replacing Claude Code's own permission prompts for genuinely ambiguous actions.
- Scanning file contents for secrets (that's a different tool).
- Managing MCP server permissions (future: `csa enable --mcp`).

---

## Manual uninstall (if you skipped `csa disable`)

If you removed the package without running `csa disable` first, the hook entry
still sits in your settings. Clean it up by hand:

1. In `~/.claude/settings.json` (and each project's `.claude/settings.local.json`),
   remove the `hooks.PreToolUse` entry whose command ends in
   `csa/hooks/pretool-guard.js` (0.1.x also marked it with `"__csa": "csa-managed"`).
   Leave other `PreToolUse` entries untouched.
2. Optional: remove the CSA rules. `~/.claude/csa/state.json` lists exactly which
   rules CSA added to each file, and `~/.claude/csa/backups/` holds the pre-CSA copies.
3. Delete the `~/.claude/csa` folder (on Windows: `%USERPROFILE%\.claude\csa`).

---

## License

MIT.
