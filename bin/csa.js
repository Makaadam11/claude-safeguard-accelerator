#!/usr/bin/env node
'use strict';

const { Command } = require('commander');
const pkg = require('../package.json');
const log = require('../src/util/logger');

const program = new Command();
program
  .name('csa')
  .description('Claude Safeguard Accelerator — safer, faster Claude Code.')
  .version(pkg.version, '-v, --version');

function handle(fn) {
  return async (...args) => {
    try {
      await fn(...args);
    } catch (e) {
      if (!e.quiet) log.error(e.message || String(e));
      process.exit(e.exitCode || 1);
    }
  };
}

const cmd = (name) => require(`../src/commands/${name}`);

program
  .command('init')
  .description('Start of a project: detect the stack, suggest packs, flag renamed/changed config files.')
  .option('--apply', 'enable CSA in this project with the suggested packs')
  .option('--claude-md', 'write the detected project facts into CLAUDE.md (managed block)')
  .option('--edits', 'with --apply: also auto-approve file edits and mutating git')
  .option('--global', 'with --apply: also apply generic packs (git) to ~/.claude/settings.json')
  .option('--json', 'print detection results as JSON')
  .action(handle((opts) => cmd('init').run(opts)));

program
  .command('enable')
  .description('Apply safeguards to global and/or local Claude Code settings.')
  .option('--global', 'apply to ~/.claude/settings.json only')
  .option('--local', 'apply to ./.claude/settings.local.json only')
  .option('--pack <names>', 'comma-separated rule packs (e.g. node,python,godot). Replaces the default git pack.')
  .option('--edits', 'also auto-approve Write/Edit/NotebookEdit and mutating git (add/commit/pull/checkout). Secret and system paths stay blocked.')
  .option('--no-git', 'skip the git pack that is enabled by default')
  .action(handle((opts) => cmd('enable').run(opts)));

program
  .command('disable')
  .description("Remove CSA's rules and hook (your own changes stay).")
  .option('--global', 'only ~/.claude/settings.json')
  .option('--local', 'only ./.claude/settings.local.json')
  .option('--all', 'every settings file CSA manages, in all projects')
  .option('--restore', 'put files back byte-for-byte as they were before CSA (drops later edits)')
  .action(handle((opts) => cmd('disable').run(opts)));

program
  .command('sync')
  .description('Re-apply current rules + hook everywhere CSA is enabled. Run after upgrading CSA.')
  .option('--dry-run', 'show what would change without writing')
  .action(handle((opts) => cmd('sync').run(opts)));

program
  .command('pack <action> <names...>')
  .description('Add or remove rule packs: csa pack add godot,dotnet  (default: this project)')
  .option('--global', 'change ~/.claude/settings.json')
  .option('--local', 'change ./.claude/settings.local.json (default)')
  .action(handle((action, names, opts) => cmd('pack').run(action, names, opts)));

program
  .command('rules [action] [rules...]')
  .description('Your own rules: add | remove | list | path. Applied automatically.')
  .option('--ask', 'add to the ask list (always prompt)')
  .option('--deny', 'add to the deny list (always block)')
  .option('--project', 'store in ./.claude/csa.json (this project, can be committed)')
  .option('--force', 'save even if the rule looks invalid')
  .option('--no-sync', 'save only; apply later with `csa sync`')
  .addHelpText(
    'after',
    `
Examples:
  csa rules add "Bash(make test)"                 allow everywhere
  csa rules add --ask "Bash(git push:*)"          always ask
  csa rules add --deny --project "Edit(assets/**)" block in this project
  csa rules remove "Bash(make test)"`
  )
  .action(handle((action, rules, opts) => cmd('rules').run(action, rules, opts)));

program
  .command('status')
  .description('Show whether CSA is active, which packs, and which settings are managed.')
  .action(handle(() => cmd('status').run()));

program
  .command('stats')
  .description('Show hook block/ask counters.')
  .option('--json', 'output raw JSON')
  .option('--recent', 'include recent events')
  .action(handle((opts) => cmd('stats').run(opts)));

program
  .command('list <target>')
  .description('Print rules: allow | ask | deny | packs | hooks.')
  .option('--pack <names>', 'comma-separated packs for allow/ask/deny listings')
  .action(handle((target, opts) => cmd('list').run(target, opts)));

program
  .command('diff')
  .description('Show diff between current settings and most recent backup.')
  .action(handle(() => cmd('diff').run()));

program
  .command('doctor')
  .description('Check settings against what current Claude Code expects; --fix repairs.')
  .option('--fix', 'repair fixable issues (same as `csa sync`)')
  .action(handle((opts) => cmd('doctor').run(opts)));

program
  .command('desktop [dirs...]')
  .description('Claude Desktop: print (or --write) a filesystem MCP server entry that runs behind the CSA guard.')
  .option('--write', 'merge the entry into claude_desktop_config.json (keeps a backup)')
  .option('--name <name>', 'name of the MCP server entry', 'filesystem-guarded')
  .option('--config <path>', 'path to claude_desktop_config.json if it is not in the default place')
  .action(handle((dirs, opts) => cmd('desktop').run(dirs, opts)));

program
  .command('mcp-guard <command> [args...]')
  .description('Run an MCP server behind the CSA guard: csa mcp-guard -- npx -y <server> <args>. For MCP client configs.')
  .action(handle((command, args) => cmd('mcp-guard').run(command, args)));

program
  .command('update')
  .description('Check npm for a newer CSA and whether your settings need `csa sync`.')
  .action(handle(() => cmd('update').run()));

program.parseAsync(process.argv).catch((e) => {
  log.error(e.message || String(e));
  process.exit(1);
});
