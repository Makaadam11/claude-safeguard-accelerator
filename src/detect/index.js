// Looks at a project folder and works out:
//   1. which rule packs fit it (node, python, godot, unity, ...)
//   2. "facts" Claude should know (package manager, engine version, config format)
//   3. warnings about config files whose names or formats changed between tool
//      versions, where an AI trained on older docs tends to edit the wrong file
//      or write the old format.
const fs = require('fs');
const path = require('path');
const { availablePacks, loadPack } = require('../rules');

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'target', 'Library', 'Temp', 'obj', 'bin', '.godot', 'vendor', '.venv', 'venv', '__pycache__']);

function exists(cwd, rel) {
  return fs.existsSync(path.join(cwd, rel));
}

function readText(cwd, rel) {
  try {
    return fs.readFileSync(path.join(cwd, rel), 'utf8');
  } catch (_) {
    return null;
  }
}

function readJson(cwd, rel) {
  const raw = readText(cwd, rel);
  if (raw == null) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

// Top-level files plus one level of subfolders (solutions often keep the
// .csproj one level down).
function shallowFiles(cwd) {
  const out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(cwd, { withFileTypes: true });
  } catch (_) {
    return out;
  }
  for (const e of entries) {
    if (e.isFile()) out.push(e.name);
    else if (e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) {
      try {
        for (const f of fs.readdirSync(path.join(cwd, e.name), { withFileTypes: true })) {
          if (f.isFile()) out.push(`${e.name}/${f.name}`);
        }
      } catch (_) {
        // unreadable folder
      }
    }
  }
  return out;
}

function detectPacks(cwd, files) {
  const found = [];
  for (const name of availablePacks()) {
    const d = loadPack(name).detect;
    if (!d) continue;
    const hit =
      (d.files || []).find((f) => exists(cwd, f)) ||
      (d.dirs || []).find((f) => exists(cwd, f)) ||
      (d.extensions || [])
        .map((ext) => files.find((f) => f.toLowerCase().endsWith(ext)))
        .find(Boolean);
    if (hit) found.push({ name, reason: hit });
  }
  return found;
}

// Tools that accept several config file names. Two at once means one is
// silently ignored, and Claude may well edit that one.
const DUPLICATE_CONFIGS = [
  { tool: 'Prettier', names: ['.prettierrc', '.prettierrc.json', '.prettierrc.yaml', '.prettierrc.yml', '.prettierrc.json5', '.prettierrc.js', '.prettierrc.cjs', '.prettierrc.mjs', '.prettierrc.toml', 'prettier.config.js', 'prettier.config.cjs', 'prettier.config.mjs', 'prettier.config.ts'] },
  { tool: 'Vite', names: ['vite.config.js', 'vite.config.mjs', 'vite.config.cjs', 'vite.config.ts', 'vite.config.mts'] },
  { tool: 'Vitest', names: ['vitest.config.js', 'vitest.config.mjs', 'vitest.config.ts', 'vitest.config.mts'] },
  { tool: 'Jest', names: ['jest.config.js', 'jest.config.cjs', 'jest.config.mjs', 'jest.config.ts', 'jest.config.json'] },
  { tool: 'Next.js', names: ['next.config.js', 'next.config.mjs', 'next.config.ts'] },
  { tool: 'Babel', names: ['.babelrc', '.babelrc.json', '.babelrc.js', 'babel.config.js', 'babel.config.json', 'babel.config.cjs', 'babel.config.mjs'] },
  { tool: 'PostCSS', names: ['postcss.config.js', 'postcss.config.cjs', 'postcss.config.mjs', 'postcss.config.ts', '.postcssrc', '.postcssrc.json'] },
  { tool: 'Gradle', names: ['build.gradle', 'build.gradle.kts'] },
];

function majorOf(range) {
  const m = /(\d+)/.exec(String(range || ''));
  return m ? Number(m[1]) : null;
}

function nodeChecks(cwd, facts, warnings) {
  const pkg = readJson(cwd, 'package.json');
  if (!pkg) return;
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };

  // Package manager: lockfile is the ground truth.
  const locks = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lock', 'bun'],
    ['bun.lockb', 'bun'],
    ['package-lock.json', 'npm'],
  ].filter(([f]) => exists(cwd, f));
  const managers = Array.from(new Set(locks.map(([, m]) => m)));
  const declared = typeof pkg.packageManager === 'string' ? pkg.packageManager.split('@')[0] : null;
  if (managers.length > 1) {
    warnings.push(`Several lockfiles (${locks.map(([f]) => f).join(', ')}). Pick one package manager and delete the other lockfiles.`);
  }
  const pm = declared || managers[0];
  if (pm) facts.push(`Package manager: ${pm}${declared ? ' (package.json "packageManager")' : ` (${locks[0][0]})`}. Use \`${pm}\` commands, not other package managers.`);
  if (declared && managers.length && !managers.includes(declared)) {
    warnings.push(`package.json says packageManager "${declared}" but the lockfile is for ${managers.join('/')}.`);
  }
  if (pkg.type === 'module') facts.push('package.json has "type": "module": .js files are ES modules (use import/export; CommonJS needs .cjs).');

  // ESLint 9 switched to flat config; .eslintrc* is ignored by default.
  const legacy = ['.eslintrc', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.json', '.eslintrc.yml', '.eslintrc.yaml'].filter((f) => exists(cwd, f));
  const flat = ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts', 'eslint.config.mts'].filter((f) => exists(cwd, f));
  const eslintMajor = majorOf(deps.eslint);
  if (flat.length) facts.push(`ESLint uses flat config (${flat[0]}). Do not create .eslintrc files.`);
  if (flat.length && legacy.length) warnings.push(`ESLint: both flat config (${flat.join(', ')}) and legacy ${legacy.join(', ')}. The legacy file is ignored; remove it.`);
  if (!flat.length && legacy.length && eslintMajor >= 9) {
    warnings.push(`ESLint ${eslintMajor} ignores ${legacy[0]} by default. Migrate to eslint.config.js (npx @eslint/migrate-config ${legacy[0]}).`);
  } else if (!flat.length && legacy.length) {
    facts.push(`ESLint uses legacy config (${legacy[0]}). Keep that format unless migrating on purpose.`);
  }

  // Tailwind 4 is configured in CSS; the JS config is only read via @config.
  const twMajor = majorOf(deps.tailwindcss);
  const twConfig = ['tailwind.config.js', 'tailwind.config.cjs', 'tailwind.config.mjs', 'tailwind.config.ts'].find((f) => exists(cwd, f));
  if (twMajor >= 4) {
    facts.push('Tailwind CSS v4: configure in CSS (@import "tailwindcss"; @theme { ... }), not tailwind.config.js.');
    if (twConfig) warnings.push(`Tailwind v4 with ${twConfig}: that file is only used if a stylesheet loads it with @config.`);
  } else if (twMajor && twConfig) {
    facts.push(`Tailwind CSS v${twMajor}: configured in ${twConfig}.`);
  }
}

function pythonChecks(cwd, facts, warnings) {
  if (exists(cwd, 'uv.lock')) facts.push('Python deps are managed with uv (uv.lock). Use `uv add` / `uv run`, not pip install.');
  else if (exists(cwd, 'poetry.lock')) facts.push('Python deps are managed with Poetry (poetry.lock). Use `poetry add` / `poetry run`.');
  else if (exists(cwd, 'pdm.lock')) facts.push('Python deps are managed with PDM (pdm.lock).');
  if (exists(cwd, 'pyproject.toml') && exists(cwd, 'setup.py')) {
    warnings.push('Both pyproject.toml and setup.py exist. Check which one holds the real metadata before editing either.');
  }
  if (exists(cwd, 'requirements.txt') && (exists(cwd, 'uv.lock') || exists(cwd, 'poetry.lock'))) {
    warnings.push('requirements.txt exists next to a lockfile. It is probably an export; add dependencies through the lockfile tool instead.');
  }
}

function composeChecks(cwd, facts, warnings) {
  const modern = ['compose.yaml', 'compose.yml'].filter((f) => exists(cwd, f));
  const legacy = ['docker-compose.yml', 'docker-compose.yaml'].filter((f) => exists(cwd, f));
  if (modern.length && legacy.length) {
    warnings.push(`Both ${modern[0]} and ${legacy[0]}: Docker Compose uses ${modern[0]} and ignores the other.`);
  }
  if (modern.length || legacy.length) {
    facts.push(`Docker Compose file: ${(modern[0] || legacy[0])}. Use \`docker compose\` (v2), not \`docker-compose\`. The top-level "version:" key is obsolete.`);
  }
}

function godotChecks(cwd, facts) {
  const proj = readText(cwd, 'project.godot');
  if (!proj) return;
  const cv = Number((/config_version\s*=\s*(\d+)/.exec(proj) || [])[1]);
  const feat = (/config\/features\s*=\s*PackedStringArray\(([^)]*)\)/.exec(proj) || [])[1] || '';
  const ver = (/"(\d+\.\d+)"/.exec(feat) || [])[1];
  const usesCs = /dotnet|C#/.test(feat) || /\[dotnet\]/.test(proj);
  if (cv >= 5) {
    facts.push(
      `Godot ${ver || '4.x'} project (config_version=${cv}). Use Godot 4 / GDScript 2.0: @export, @onready, await, CharacterBody2D/3D, velocity property + move_and_slide() with no args, signal.connect(callable). Not Godot 3 (export var, onready, yield, KinematicBody).`
    );
  } else if (cv) {
    facts.push(`Godot 3.x project (config_version=${cv}). Use Godot 3 GDScript (export var, onready, yield, KinematicBody2D). Do not use Godot 4 syntax.`);
  }
  if (usesCs) facts.push('Godot project uses C# (.NET).');
  facts.push('Godot: .godot/ is a generated cache and *.import / *.uid files are engine-managed; do not hand-edit them.');
}

function unityChecks(cwd, facts) {
  const pv = readText(cwd, 'ProjectSettings/ProjectVersion.txt');
  if (!pv) return;
  const ver = (/m_EditorVersion:\s*(\S+)/.exec(pv) || [])[1];
  facts.push(`Unity ${ver || '(unknown version)'} project. Every asset has a .meta file with a GUID: move/rename assets together with their .meta, never regenerate GUIDs.`);
  const manifest = readJson(cwd, 'Packages/manifest.json');
  const deps = (manifest && manifest.dependencies) || {};
  if (deps['com.unity.inputsystem']) {
    facts.push('Unity Input System package is installed: prefer UnityEngine.InputSystem over legacy Input.GetKey/GetAxis (legacy only works if Active Input Handling is "Both").');
  }
  if (deps['com.unity.render-pipelines.universal']) facts.push('Render pipeline: URP. Built-in pipeline shaders/materials will render pink.');
  else if (deps['com.unity.render-pipelines.high-definition']) facts.push('Render pipeline: HDRP.');
}

function unrealChecks(cwd, facts, files) {
  const up = files.find((f) => f.endsWith('.uproject'));
  if (!up) return;
  const data = readJson(cwd, up);
  const ver = data && data.EngineAssociation;
  facts.push(`Unreal Engine ${ver || ''} project (${up}). Binaries/, Intermediate/, Saved/, DerivedDataCache/ are generated; .uasset/.umap are binary and must be edited in the editor.`.replace('  ', ' '));
}

function duplicateChecks(cwd, warnings) {
  for (const { tool, names } of DUPLICATE_CONFIGS) {
    const present = names.filter((n) => exists(cwd, n));
    if (present.length > 1) {
      warnings.push(`${tool}: several config files (${present.join(', ')}). Only one is used; Claude may edit the wrong one.`);
    }
  }
}

function claudeChecks(cwd, facts, warnings) {
  if (exists(cwd, 'CLAUDE.md') && exists(cwd, '.claude/CLAUDE.md')) {
    warnings.push('Both CLAUDE.md and .claude/CLAUDE.md exist. Claude Code loads both; keep instructions in one to avoid conflicts.');
  }
}

function detectProject(cwd = process.cwd()) {
  const files = shallowFiles(cwd);
  const packs = detectPacks(cwd, files);
  const facts = [];
  const warnings = [];
  nodeChecks(cwd, facts, warnings);
  pythonChecks(cwd, facts, warnings);
  composeChecks(cwd, facts, warnings);
  godotChecks(cwd, facts);
  unityChecks(cwd, facts);
  unrealChecks(cwd, facts, files);
  duplicateChecks(cwd, warnings);
  claudeChecks(cwd, facts, warnings);
  return { cwd, packs, facts, warnings };
}

// --- CLAUDE.md block --------------------------------------------------------------
const START = '<!-- csa:project-notes:start -->';
const END = '<!-- csa:project-notes:end -->';

function renderNotes(result) {
  const lines = [START, '## Project facts (generated by `csa init --claude-md`)', ''];
  lines.push('Check these before editing config files or writing engine code. Re-run `csa init --claude-md` after upgrading tools.', '');
  for (const f of result.facts) lines.push(`- ${f}`);
  if (result.warnings.length) {
    lines.push('', '### Config conflicts to resolve', '');
    for (const w of result.warnings) lines.push(`- ${w}`);
  }
  lines.push(END);
  return lines.join('\n');
}

// Insert or replace the managed block, leaving the rest of CLAUDE.md alone.
function writeClaudeMd(cwd, result) {
  const file = path.join(cwd, 'CLAUDE.md');
  const block = renderNotes(result);
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  let next;
  const s = current.indexOf(START);
  const e = current.indexOf(END);
  if (s !== -1 && e > s) {
    next = current.slice(0, s) + block + current.slice(e + END.length);
  } else {
    next = current ? `${current.replace(/\s*$/, '')}\n\n${block}\n` : `${block}\n`;
  }
  fs.writeFileSync(file, next, 'utf8');
  return file;
}

module.exports = { detectProject, renderNotes, writeClaudeMd, START, END };
