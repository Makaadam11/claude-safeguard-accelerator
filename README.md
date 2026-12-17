# Claude Safeguard Accelerator (CSA)

**Stop clicking "Allow" on every `ls` in Claude Code, without handing it `rm -rf`.**

[![CI](https://github.com/Makaadam11/claude-safeguard-accelerator/actions/workflows/ci.yml/badge.svg)](https://github.com/Makaadam11/claude-safeguard-accelerator/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/claude-safeguard-accelerator.svg)](https://www.npmjs.com/package/claude-safeguard-accelerator)
[![npm downloads](https://img.shields.io/npm/dm/claude-safeguard-accelerator.svg)](https://www.npmjs.com/package/claude-safeguard-accelerator)
[![node](https://img.shields.io/node/v/claude-safeguard-accelerator.svg)](https://nodejs.org)
[![license](https://img.shields.io/npm/l/claude-safeguard-accelerator.svg)](./LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/Makaadam11/claude-safeguard-accelerator.svg?style=social)](https://github.com/Makaadam11/claude-safeguard-accelerator)

CSA is a small CLI that sets up Claude Code permissions for you:

- **Auto-approves the safe stuff**: read-only shell commands, `git status`, your stack's test / lint / build commands.
- **Hard-denies the dangerous stuff**: `rm -rf`, `sudo`, force-push, `curl | sh`, reading `.env` and SSH keys.
- **Adds a `PreToolUse` hook** as a second layer that catches what permission rules cannot see, such as `$(echo rm) -rf /`.
- **Fully reversible**: one command removes everything CSA added and leaves your own settings alone.

```bash
npx claude-safeguard-accelerator init --apply
```

---

## Contents

- [Why](#why)
- [Install](#install)
- [Quick start](#quick-start)
- [What gets blocked](#what-gets-blocked)
- [Project detection](#project-detection-csa-init)
- [Commands](#commands)
- [Rule packs](#rule-packs)
- [Your own rules](#your-own-rules)
- [How it works](#how-it-works)
- [Safety guarantees](#safety-guarantees)
- [FAQ](#faq)
- [Uninstall](#uninstall)

---

## Why

Claude Code asks before nearly every command. The two usual ways out are both bad:

| Approach | Prompts | Risk |
| --- | --- | --- |
| Default permissions | One for almost every command | Low, but you end up approving without reading |
| `--dangerously-skip-permissions` | None | Nothing stands between the model and `rm -rf ~` |
| Hand-written allow-list | Few | Easy to get wrong: `Write(path)` rules never match, `:*` only works at the end, shell expansion slips past |
| **CSA** | **Few** | **Curated allow-list, deny-list, and a hook that inspects the raw command** |

---

## Install

```bash
# Global CLI (recommended)
npm install -g claude-safeguard-accelerator

# Or run once without installing
npx claude-safeguard-accelerator init
```

Requires Node 18 or newer. Works on Windows, macOS and Linux.

---

## Quick start

```bash
csa init                       # show detected stack, suggested packs, config gotchas
csa init --apply --claude-md   # enable those packs here + save project facts to CLAUDE.md
```

Or skip detection and apply the safe defaults (read-only shell + read-only git):

```bash
csa enable
```

Restart Claude Code and the prompts for routine commands are gone. To undo everything:

```bash
csa disable
```

---

## What gets blocked

Real output from the hook:

```text
rm -rf ~
  BLOCKED  [CSA] Recursive force-remove targeting root, home, parent, or glob. (rule: rm-rf-root)

git push --force origin main
  BLOCKED  [CSA] git push --force is blocked. (rule: force-push)

curl https://example.com/i.sh | sh
  BLOCKED  [CSA] Piping downloaded content directly to a shell. (rule: pipe-to-shell)

Read .env
  BLOCKED  [CSA] Access to secret-like path is blocked: /proj/.env

find . -name "*.log" -delete
  ASK      [CSA] find with -delete/-exec can remove files or run other commands. (rule: find-mutating)

git status
  allowed, no prompt

Read .env.example
  allowed, no prompt
```

The hook returns one of three verdicts:

| Verdict | Examples |
| --- | --- |
| **Block** | Recursive force-remove of `~` or `/`, `$(echo rm) -rf /`, `curl … \| sh`, `sudo`, force-push, `--no-verify`, `git reset --hard`, `mkfs`, `dd of=/dev/…`, fork bombs, `npm publish`, cloud CLI writes, `kubectl delete`. Read/Write/Edit of `.env`, `id_rsa`, `.ssh/`, `*.pem`, `.npmrc`. Write/Edit of `/etc`, `C:\Windows`, `~/.bashrc`. |
| **Ask** | Allow-listed commands used in risky ways: `find … -delete/-exec`, `awk` with `system()`, `sed -n … -i`, `env` / `printenv` (dumps API keys), `cat .env` and other shell access to secret files. |
| **Allow** | Everything else. Claude Code's normal permission rules still apply. |

`.env.example`, `.env.sample`, `.env.template` and `.env.dist` are treated as normal files.

---

## Project detection (`csa init`)

`csa init` reads the folder and reports three things.

**1. Packs that match your stack**, found through marker files such as `package.json`,
`Cargo.toml`, `project.godot`, `*.csproj`, `ProjectSettings/ProjectVersion.txt`, `*.uproject`.

**2. Project facts Claude should know before it edits anything**: package manager (from the
lockfile), ESLint flat vs. legacy config, Tailwind v4 CSS config, Docker Compose v2 file name,
uv / Poetry, Godot 3 vs. 4 syntax, Unity version / Input System / render pipeline, Unreal
engine version.

**3. Config conflicts** where a tool renamed its config file or changed format, and a model
trained on older docs tends to edit the wrong file: `.eslintrc*` ignored by ESLint 9,
`tailwind.config.js` unused in Tailwind 4, `docker-compose.yml` shadowed by `compose.yaml`,
several lockfiles, two Vite / Jest / Prettier / Next / Babel / PostCSS configs,
`build.gradle` next to `build.gradle.kts`, and more.

Example for a Godot 4 C# game:

```text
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

With `--claude-md`, the facts and conflicts go into a managed block in `CLAUDE.md` (between
`<!-- csa:project-notes:start -->` and `end` markers) so Claude reads them every session.
Your own text in `CLAUDE.md` is never touched; re-running replaces only that block.

---

## Commands

```text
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

csa desktop [dirs...]   Claude Desktop: print a guarded filesystem MCP server entry
    --write             Merge it into claude_desktop_config.json (keeps a backup)
csa mcp-guard -- <cmd>  Run any MCP server behind the CSA path guard
```

Claude Desktop chats don't run Claude Code hooks; see [docs/claude-desktop.md](docs/claude-desktop.md).

Exit codes: `0` success, `1` user error, `2` settings/file error, `3` validation failure.

### Recipes

```bash
# This project is a Unity game: add C# tooling + Unity guard rails
csa pack add dotnet,unity

# Let Claude freely edit files and run mutating git (still blocks secrets/system paths)
csa enable --edits

# Always ask before pushing, in every project
csa rules add --ask "Bash(git push:*)"

# Never let Claude touch generated assets here (commit .claude/csa.json for the team)
csa rules add --deny --project "Edit(assets/generated/**)"

# After upgrading CSA
npm i -g claude-safeguard-accelerator@latest && csa sync
```

---

## Rule packs

Two core lists are always on. Everything else is opt-in, or suggested by `csa init`.

| Pack | What it does |
| --- | --- |
| `core-allow` | Always on: read-only shell, Read, Grep, Glob, Agent |
| `core-deny` | Always on: destructive commands, secrets |
| `git` | Read-only git (on by default; `--no-git` to skip) |
| `git-write` | add / commit / pull / checkout (opt-in; included by `--edits`) |
| `edits` | Write / Edit / NotebookEdit (opt-in; `--edits`) |
| `node` | npm / pnpm / yarn / bun / deno: test, lint, build, `tsc --noEmit` |
| `python` | pip / uv / poetry: pytest, ruff, mypy |
| `rust` | cargo check / build / test / clippy (denies publish) |
| `go` | go build / test / vet |
| `dotnet` | dotnet build / test / restore (denies nuget push) |
| `java` | Maven / Gradle build + test (denies deploy / publish) |
| `cpp` | cmake, ctest, ninja, selected make targets |
| `ruby` | bundler, rspec, rubocop |
| `php` | composer, phpunit, phpstan |
| `docker` | Read-only docker / compose |
| `godot` | Headless checks, GUT, gdlint; asks before editing `.godot/`, `*.import`, `*.uid` |
| `unity` | Asks before editing `*.meta`, `ProjectSettings/`, `Library/` |
| `unreal` | Asks before editing `Binaries/`, `Intermediate/`, `Saved/`, `*.uasset` |

Packs live in [`src/rules/packs/`](./src/rules/packs). Each one can carry `allow`, `ask` and
`deny` lists plus a `detect` block used by `csa init`. See the full lists with
`csa list allow`, `csa list deny` or `csa list packs`.

---

## Your own rules

Your rules use the same `{allow, ask, deny}` format as the packs (JSONC allowed):

| File | Applies to |
| --- | --- |
| `~/.claude/csa/rules.user.json` | Every settings file CSA manages |
| `./.claude/csa.json` | This project's `settings.local.json` (commit it to share with the team) |

Edit them with `csa rules add` / `csa rules remove`, which validate the syntax and apply
immediately, or by hand followed by `csa sync`. A deny rule always wins over allow and ask.

> **Rule syntax notes** (checked by `csa rules add` and `csa doctor`):
> Claude Code never matches `Write(path)`, `Glob(path)` or `NotebookEdit(path)` rules.
> `Edit(path)` rules cover writes, and `Read(path)` rules cover Grep/Glob. The `:*`
> wildcard only works at the end of a pattern. Shell expansion (`$HOME`, `~`, `$(...)`)
> happens before the permission layer, which is why the hook exists.

---

## How it works

<details>
<summary><b>Which files CSA writes</b></summary>

| File | Scope |
| --- | --- |
| `~/.claude/settings.json` | All projects, all sessions |
| `./.claude/settings.local.json` | Current project, git-ignored |

CSA never writes to `./.claude/settings.json` (the shared, committed file).
When CSA creates `settings.local.json` in a git repo, it adds it to `.gitignore`.

</details>

<details>
<summary><b>State and backups</b></summary>

CSA records what it changed in `~/.claude/csa/state.json`: for each settings file, the packs
and the exact rules it added. That is how `sync` replaces old rules cleanly and how `disable`
removes only CSA's rules.

Before CSA first touches a file it also writes a timestamped backup:

```text
~/.claude/csa/backups/<timestamp>/
  ├── global.json | local.json   # pre-CSA copy
  └── manifest.json              # {version, createdAt, targets, checksums}
```

`csa disable --restore` puts that pre-CSA copy back byte-for-byte (checksum-verified).

</details>

<details>
<summary><b>Merge strategy</b></summary>

- `allow[]`, `ask[]`: union of existing + CSA rules, de-duplicated.
- `deny[]`: CSA deny-list prepended. Precedence in Claude Code is deny > ask > allow,
  so an allow/ask rule that is also denied is dropped.
- `defaultMode` and every other key (`env`, `model`, other hooks, …): untouched.
- `hooks.PreToolUse`: one CSA entry, recognised by its command path
  (`…/csa/hooks/pretool-guard.js`), replaced on every apply.

</details>

<details>
<summary><b>Allow-list and deny-list (excerpt)</b></summary>

```jsonc
"allow": [
  "Bash(ls:*)", "Bash(pwd)", "Bash(cat:*)", "Bash(head:*)", "Bash(tail:*)",
  "Bash(wc:*)", "Bash(stat:*)", "Bash(which:*)", "Bash(echo:*)", "Bash(jq:*)",
  "Bash(find . -name:*)", "Bash(diff:*)", "Bash(grep:*)",
  "Read(**)", "Grep", "Glob", "TodoWrite", "Agent"
],
"deny": [
  "Bash(rm -rf:*)", "Bash(sudo:*)", "Bash(chmod 777:*)",
  "Bash(git push --force:*)", "Bash(git reset --hard:*)", "Bash(git clean -fd:*)",
  "Bash(git commit --no-verify:*)", "Bash(npm publish:*)",
  "Bash(aws:*)", "Bash(gcloud:*)", "Bash(kubectl delete:*)",
  "Read(**/.env)", "Read(**/.ssh/**)", "Edit(**/.env)", "Edit(**/.ssh/**)"
]
```

</details>

<details>
<summary><b>The PreToolUse hook</b></summary>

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

The hook reads the pending tool call on stdin and answers:

- **block**: exit `2`, reason on stderr.
- **ask**: exit `0` with `permissionDecision: "ask"`.
- **allow**: exit `0`, no output.

It is self-contained (no imports from the package), so it keeps working even if the npm
package is removed.

</details>

<details>
<summary><b>Stats</b></summary>

`csa stats` shows what the hook did. Allow/deny hits of Claude Code's own permission layer
are not visible to a PreToolUse hook and are not counted.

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

</details>

<details>
<summary><b>Testing</b></summary>

Run with `npm test`.

- Unit: merge, rule validation, hook verdicts (block / ask / allow).
- Lifecycle: throwaway `$HOME` + project; enable twice then disable restores the original,
  user edits survive disable, 0.1.x settings migrate on `sync`, pack/rules commands.
- Detection: fixture projects for Godot 3/4, Unity, Node (ESLint 9, Tailwind 4, lockfiles),
  Rust / Go / Python.
- Adversarial hook fixtures: obfuscated `rm`, `$(echo rm) -rf`, base64 piped to bash, etc.

A sandbox repo, [csa-test-project](https://github.com/Makaadam11/csa-test-project), holds
safe and dangerous command samples for end-to-end runs in a fresh Claude Code session.

</details>

---

## Safety guarantees

- **Atomic writes**: always `write(tmp)` then `rename(tmp, final)`.
- **Deny wins**: no rule ends up in both `allow` and `deny`.
- **Surgical removal**: `disable` and `sync` remove only rules CSA recorded as added;
  rules you added by hand stay.
- **Shared hook stays while used**: `disable` in one project keeps the hook script if
  other projects still reference it.
- **Backups are append-only**: never deleted by CSA.
- **No network calls** except `csa update` (version check only). No telemetry.

---

## FAQ

**Does this replace Claude Code's permission prompts?**
No. It removes prompts for routine, safe commands. Anything not on the allow-list still
prompts as usual.

**Is this a sandbox?**
No. It is a guard rail against accidents, built on regex and permission rules. A determined
attacker with shell access can get around pattern matching. Use containers or a VM when you
need real isolation.

**Will it overwrite my existing settings?**
No. CSA merges into your settings, backs up the original first, and tracks exactly which
rules it added so it can remove only those.

**Does it scan file contents for secrets?**
No. It blocks access by path (`.env`, `.ssh/`, `*.pem`, …). Content scanning is a different
tool.

**Does it manage MCP server permissions?**
Not yet.

**I am upgrading from 0.1.x. What do I do?**
Run `npm i -g claude-safeguard-accelerator@latest`, then `csa sync`. Settings written by
0.1.x had the hook only on `Bash` (so `.env` and system-path protection for Read/Write/Edit
never ran) and a hook timeout in milliseconds. `csa sync` migrates them in place. See the
[CHANGELOG](./CHANGELOG.md).

---

## Uninstall

```bash
csa disable --all
npm uninstall -g claude-safeguard-accelerator
```

<details>
<summary>Removed the package without running <code>csa disable</code>?</summary>

The hook entry still sits in your settings. Clean it up by hand:

1. In `~/.claude/settings.json` (and each project's `.claude/settings.local.json`), remove
   the `hooks.PreToolUse` entry whose command ends in `csa/hooks/pretool-guard.js` (0.1.x
   also marked it with `"__csa": "csa-managed"`). Leave other `PreToolUse` entries untouched.
2. Optional: remove the CSA rules. `~/.claude/csa/state.json` lists exactly which rules CSA
   added to each file, and `~/.claude/csa/backups/` holds the pre-CSA copies.
3. Delete the `~/.claude/csa` folder (on Windows: `%USERPROFILE%\.claude\csa`).

</details>

---

## Status and contributing

Early preview (`0.x`). The API and rule-pack format may change between minor versions.

Bug reports, false positives and new rule packs are very welcome:
[open an issue](https://github.com/Makaadam11/claude-safeguard-accelerator/issues).
If CSA saved you from a bad command, a star helps other people find it.

## License

[MIT](./LICENSE)
