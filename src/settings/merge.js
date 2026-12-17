// Pure functions that merge CSA rules into a Claude Code settings object
// and take them back out again. No file I/O here, so everything is unit-testable.

const CSA_MARKER = 'csa-managed';

// Tools the PreToolUse hook inspects. Bash is checked for dangerous commands,
// the file tools and every MCP tool (mcp__<server>__<tool>) are checked for
// secret and system paths. The `.*` makes Claude Code read this as a regex,
// and regex matchers are unanchored, hence the explicit ^( ... )$.
const HOOK_MATCHER = '^(Bash|Read|Write|Edit|MultiEdit|NotebookEdit|mcp__.*)$';

// Claude Code reads hook `timeout` in SECONDS. v0.1.x wrote 5000 by mistake.
const HOOK_TIMEOUT_SECONDS = 10;

const LISTS = ['allow', 'ask', 'deny'];

function uniq(arr) {
  return Array.from(new Set(arr));
}

function asList(v) {
  return Array.isArray(v) ? v : [];
}

// A hook entry belongs to CSA if it carries the legacy marker or runs our script.
function isCsaHookEntry(h) {
  if (!h || typeof h !== 'object') return false;
  if (h.__csa === CSA_MARKER) return true;
  return asList(h.hooks).some(
    (x) =>
      x &&
      typeof x.command === 'string' &&
      /[\\/]csa[\\/]hooks[\\/]pretool-guard\.js/.test(x.command)
  );
}

function findCsaHook(settings) {
  const pre = settings && settings.hooks && settings.hooks.PreToolUse;
  return asList(pre).find(isCsaHookEntry) || null;
}

function buildHookEntry(hookCommand) {
  return {
    matcher: HOOK_MATCHER,
    hooks: [{ type: 'command', command: hookCommand, timeout: HOOK_TIMEOUT_SECONDS }],
  };
}

// Precedence in Claude Code is deny > ask > allow, so a rule listed in deny
// is dropped from allow/ask (it would never apply there anyway).
function mergePermissions(existing = {}, rules = {}) {
  const deny = uniq([...asList(rules.deny), ...asList(existing.deny)]);
  const denySet = new Set(deny);
  const droppedAllow = [];
  const keep = (list) =>
    list.filter((rule) => {
      if (!denySet.has(rule)) return true;
      droppedAllow.push(rule);
      return false;
    });
  const allow = keep(uniq([...asList(existing.allow), ...asList(rules.allow)]));
  const ask = keep(uniq([...asList(existing.ask), ...asList(rules.ask)]));

  const next = { ...existing, allow, deny };
  if (ask.length > 0) next.ask = ask;
  else delete next.ask;
  return { permissions: next, droppedAllow: uniq(droppedAllow) };
}

function mergeHooks(existingHooks = {}, hookEntry) {
  const filtered = asList(existingHooks.PreToolUse).filter((h) => !isCsaHookEntry(h));
  return { ...existingHooks, PreToolUse: [...filtered, hookEntry] };
}

function mergeSettings(existing, rules, hookCommand) {
  const { permissions, droppedAllow } = mergePermissions(existing.permissions || {}, rules);
  const hooks = mergeHooks(existing.hooks || {}, buildHookEntry(hookCommand));
  return { next: { ...existing, permissions, hooks }, droppedAllow };
}

// Rules present in `after` but not in `before`, per list. This is what CSA
// "owns" and will remove again on disable/sync.
function addedRules(before = {}, after = {}) {
  const out = {};
  for (const k of LISTS) {
    const had = new Set(asList(before[k]));
    out[k] = asList(after[k]).filter((r) => !had.has(r));
  }
  return out;
}

function stripHook(existing) {
  const out = { ...existing };
  if (out.hooks && Array.isArray(out.hooks.PreToolUse)) {
    const filtered = out.hooks.PreToolUse.filter((h) => !isCsaHookEntry(h));
    if (filtered.length === 0) {
      const { PreToolUse, ...rest } = out.hooks;
      out.hooks = rest;
    } else {
      out.hooks = { ...out.hooks, PreToolUse: filtered };
    }
    if (Object.keys(out.hooks).length === 0) delete out.hooks;
  }
  return out;
}

// Remove the CSA hook plus exactly the rules CSA added earlier. Anything the
// user added by hand after `csa enable` survives.
function stripCsa(existing, added = null) {
  const out = stripHook(existing);
  if (!added || !out.permissions) return out;
  const perms = { ...out.permissions };
  for (const k of LISTS) {
    if (!Array.isArray(perms[k])) continue;
    const drop = new Set(asList(added[k]));
    perms[k] = perms[k].filter((r) => !drop.has(r));
    if (perms[k].length === 0) delete perms[k];
  }
  if (Object.keys(perms).length === 0) delete out.permissions;
  else out.permissions = perms;
  return out;
}

module.exports = {
  CSA_MARKER,
  HOOK_MATCHER,
  HOOK_TIMEOUT_SECONDS,
  LISTS,
  isCsaHookEntry,
  findCsaHook,
  mergePermissions,
  mergeHooks,
  buildHookEntry,
  mergeSettings,
  addedRules,
  stripHook,
  stripCsa,
};
