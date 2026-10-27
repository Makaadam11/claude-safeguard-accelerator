const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { detectProject, writeClaudeMd, START, END } = require('../src/detect');

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csa-detect-'));
  for (const [rel, content] of Object.entries(files)) {
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}

const packNames = (r) => r.packs.map((p) => p.name);

test('Godot 4 C# game: godot + dotnet packs, Godot 4 syntax note', () => {
  const dir = project({
    'project.godot': 'config_version=5\n[application]\nconfig/features=PackedStringArray("4.3", "C#", "Forward Plus")\n',
    'Game/Game.csproj': '<Project/>',
  });
  const r = detectProject(dir);
  assert.ok(packNames(r).includes('godot'));
  assert.ok(packNames(r).includes('dotnet'));
  assert.ok(r.facts.some((f) => /Godot 4\.3/.test(f) && /@export/.test(f)));
  assert.ok(r.facts.some((f) => /C#/.test(f)));
});

test('Godot 3 project gets the opposite advice', () => {
  const r = detectProject(project({ 'project.godot': 'config_version=4\n' }));
  assert.ok(r.facts.some((f) => /Godot 3/.test(f) && /Do not use Godot 4/.test(f)));
});

test('Unity: version, input system, URP', () => {
  const dir = project({
    'ProjectSettings/ProjectVersion.txt': 'm_EditorVersion: 2022.3.10f1\n',
    'Packages/manifest.json': { dependencies: { 'com.unity.inputsystem': '1.7.0', 'com.unity.render-pipelines.universal': '14.0.8' } },
  });
  const r = detectProject(dir);
  assert.ok(packNames(r).includes('unity'));
  assert.ok(r.facts.some((f) => /2022\.3\.10f1/.test(f)));
  assert.ok(r.facts.some((f) => /Input System/.test(f)));
  assert.ok(r.facts.some((f) => /URP/.test(f)));
});

test('Node: pnpm lockfile, ESLint 9 with legacy config, Tailwind 4 with JS config', () => {
  const dir = project({
    'package.json': { devDependencies: { eslint: '^9.10.0', tailwindcss: '^4.0.0' } },
    'pnpm-lock.yaml': '',
    '.eslintrc.json': {},
    'tailwind.config.js': '',
  });
  const r = detectProject(dir);
  assert.ok(packNames(r).includes('node'));
  assert.ok(r.facts.some((f) => /pnpm/.test(f)));
  assert.ok(r.warnings.some((w) => /ESLint 9 ignores \.eslintrc\.json/.test(w)));
  assert.ok(r.warnings.some((w) => /Tailwind v4/.test(w)));
});

test('conflicting config files are reported', () => {
  const dir = project({
    'package.json': {},
    'package-lock.json': '',
    'yarn.lock': '',
    'compose.yaml': '',
    'docker-compose.yml': '',
    'vite.config.js': '',
    'vite.config.ts': '',
  });
  const r = detectProject(dir);
  assert.ok(r.warnings.some((w) => /Several lockfiles/.test(w)));
  assert.ok(r.warnings.some((w) => /Docker Compose uses compose\.yaml/.test(w)));
  assert.ok(r.warnings.some((w) => /Vite: several config files/.test(w)));
  assert.ok(packNames(r).includes('docker'));
});

test('Rust / Go / Python(uv) detection', () => {
  const r = detectProject(project({ 'Cargo.toml': '', 'go.mod': '', 'pyproject.toml': '', 'uv.lock': '' }));
  for (const p of ['rust', 'go', 'python']) assert.ok(packNames(r).includes(p), p);
  assert.ok(r.facts.some((f) => /uv/.test(f)));
});

test('writeClaudeMd inserts once and replaces on re-run, keeping user text', () => {
  const dir = project({ 'CLAUDE.md': '# My project\n\nHand-written notes.\n', 'project.godot': 'config_version=5\n' });
  writeClaudeMd(dir, detectProject(dir));
  writeClaudeMd(dir, detectProject(dir));
  const text = fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');
  assert.equal(text.split(START).length, 2, 'exactly one managed block');
  assert.ok(text.includes(END));
  assert.ok(text.startsWith('# My project'));
  assert.ok(text.includes('Hand-written notes.'));
});
