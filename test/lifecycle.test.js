// End-to-end-ish tests for enable / sync / pack / rules / disable against a
// throwaway HOME and project folder.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src');

function sandbox() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'csa-life-home-'));
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'csa-life-proj-'));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.chdir(project);
  for (const k of Object.keys(require.cache)) if (k.startsWith(SRC)) delete require.cache[k];
  // Silence CLI output during tests.
  const write = process.stdout.write;
  process.stdout.write = () => true;
  const restore = () => (process.stdout.write = write);
  return { home, project, restore, req: (m) => require(path.join(SRC, m)) };
}

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

test('enable twice then disable gives back the original file', async () => {
  const s = sandbox();
  try {
    const gpath = path.join(s.home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(gpath), { recursive: true });
    const original = { model: 'opus', permissions: { allow: ['Bash(ls)', 'Bash(make)'] } };
    fs.writeFileSync(gpath, JSON.stringify(original));

    await s.req('commands/enable').run({ global: true });
    await s.req('commands/enable').run({ global: true, pack: 'node' });
    const mid = readJson(gpath);
    assert.ok(mid.permissions.allow.includes('Bash(npm test)'));
    assert.ok(!mid.permissions.allow.includes('Bash(git status)'), 'second enable replaces packs, no pile-up');

    await s.req('commands/disable').run({ global: true });
    assert.deepEqual(readJson(gpath), original);
  } finally {
    s.restore();
  }
});

test('disable keeps rules the user added after enable', async () => {
  const s = sandbox();
  try {
    await s.req('commands/enable').run({ local: true });
    const lpath = path.join(s.project, '.claude', 'settings.local.json');
    const data = readJson(lpath);
    data.permissions.allow.push('Bash(my-tool:*)');
    fs.writeFileSync(lpath, JSON.stringify(data));

    await s.req('commands/disable').run({ local: true });
    const after = readJson(lpath);
    assert.deepEqual(after.permissions.allow, ['Bash(my-tool:*)']);
    assert.equal(after.hooks, undefined);
  } finally {
    s.restore();
  }
});

test('disable deletes a settings file that CSA created', async () => {
  const s = sandbox();
  try {
    await s.req('commands/enable').run({ local: true });
    const lpath = path.join(s.project, '.claude', 'settings.local.json');
    assert.ok(fs.existsSync(lpath));
    await s.req('commands/disable').run({ local: true });
    assert.equal(fs.existsSync(lpath), false);
  } finally {
    s.restore();
  }
});

test('sync migrates settings written by CSA 0.1.x', async () => {
  const s = sandbox();
  try {
    const gpath = path.join(s.home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(gpath), { recursive: true });
    // What 0.1.2 wrote: Bash-only matcher, ms timeout, __csa marker, Grep(**).
    fs.writeFileSync(
      gpath,
      JSON.stringify({
        permissions: { allow: ['Bash(ls:*)', 'Grep(**)', 'Bash(custom)'], deny: ['Bash(sudo:*)', 'Write(**/.env)'] },
        hooks: {
          PreToolUse: [
            { __csa: 'csa-managed', matcher: 'Bash', hooks: [{ type: 'command', command: 'node "/x/.claude/csa/hooks/pretool-guard.js"', timeout: 5000 }] },
          ],
        },
      })
    );
    await s.req('commands/sync').run({});
    const next = readJson(gpath);
    const hooks = next.hooks.PreToolUse;
    assert.equal(hooks.length, 1);
    assert.equal(hooks[0].__csa, undefined);
    assert.equal(hooks[0].hooks[0].timeout, 10);
    assert.match(hooks[0].matcher, /Edit/);
    assert.ok(!next.permissions.allow.includes('Grep(**)'), 'legacy rule removed');
    assert.ok(next.permissions.allow.includes('Grep'));
    assert.ok(next.permissions.allow.includes('Bash(custom)'), 'user rule kept');
    assert.ok(!next.permissions.deny.includes('Write(**/.env)'));
  } finally {
    s.restore();
  }
});

test('pack add / remove changes only the project file', async () => {
  const s = sandbox();
  try {
    await s.req('commands/pack').run('add', ['godot'], {});
    const lpath = path.join(s.project, '.claude', 'settings.local.json');
    let data = readJson(lpath);
    assert.ok(data.permissions.allow.includes('Bash(gdlint:*)'));
    assert.ok(data.permissions.ask.includes('Edit(**/*.import)'));
    assert.ok(data.permissions.allow.includes('Bash(git status)'), 'git default kept');

    await s.req('commands/pack').run('remove', ['godot'], {});
    data = readJson(lpath);
    assert.ok(!data.permissions.allow.includes('Bash(gdlint:*)'));
    assert.equal(data.permissions.ask, undefined);
    assert.equal(fs.existsSync(path.join(s.home, '.claude', 'settings.json')), false);
  } finally {
    s.restore();
  }
});

test('rules add applies right away, rules remove takes it back', async () => {
  const s = sandbox();
  try {
    await s.req('commands/enable').run({ local: true });
    const lpath = path.join(s.project, '.claude', 'settings.local.json');
    await s.req('commands/rules').run('add', ['Bash(make test)'], {});
    await s.req('commands/rules').run('add', ['Bash(git push:*)'], { ask: true, project: true });
    let data = readJson(lpath);
    assert.ok(data.permissions.allow.includes('Bash(make test)'));
    assert.ok(data.permissions.ask.includes('Bash(git push:*)'));
    assert.ok(fs.existsSync(path.join(s.project, '.claude', 'csa.json')));

    await s.req('commands/rules').run('remove', ['Bash(make test)'], {});
    data = readJson(lpath);
    assert.ok(!data.permissions.allow.includes('Bash(make test)'));
  } finally {
    s.restore();
  }
});

test('rules add refuses rules Claude Code never matches', async () => {
  const s = sandbox();
  try {
    await assert.rejects(() => s.req('commands/rules').run('add', ['Write(src/**)'], {}), /not saved/);
    await assert.rejects(() => s.req('commands/rules').run('add', ['Bash(npm:* run)'], {}), /not saved/);
  } finally {
    s.restore();
  }
});

test('user deny rules are applied (were ignored in 0.1.x)', async () => {
  const s = sandbox();
  try {
    const p = path.join(s.home, '.claude', 'csa', 'rules.user.json');
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify({ deny: ['Bash(terraform:*)'] }));
    const { composeRules } = s.req('rules');
    assert.ok(composeRules({ packs: [] }).deny.includes('Bash(terraform:*)'));
  } finally {
    s.restore();
  }
});

test('doctor flags 0.1.x settings as fixable', () => {
  const s = sandbox();
  try {
    const gpath = path.join(s.home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(gpath), { recursive: true });
    fs.writeFileSync(
      gpath,
      JSON.stringify({ hooks: { PreToolUse: [{ __csa: 'csa-managed', matcher: 'Bash', hooks: [{ type: 'command', command: 'node x', timeout: 5000 }] }] } })
    );
    const { checkTarget } = s.req('commands/doctor');
    const r = checkTarget({ scope: 'global', path: gpath }, { targets: {} }, true);
    const all = r.fixable.join('\n');
    assert.match(all, /matcher/);
    assert.match(all, /seconds/);
    assert.match(all, /__csa/);
  } finally {
    s.restore();
  }
});
