import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-gateway-v032-'));
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));
process.env.USERPROFILE = temp;
process.env.HOME = temp;
delete process.env.DSH_PLUGIN_GATEWAY_STATE;
delete process.env.DSH_PROFILE_DIR;
delete process.env.DSH_PROFILE;
process.env.DSH_MARKET_DIR = path.join(temp, 'market');
delete process.env.DSH_PLUGIN_GATEWAY_NO_UPDATE_CHECK;

const { compareVersions, checkUpdate, resetUpdateCache, getCachedUpdate } = await import('./lib/update.js');
const { version } = await import('./lib/config.js');
const { default: plugin } = await import('./index.js');

// --- version parsing / comparison ---
assert.equal(compareVersions('0.3.2', '0.3.1'), 1);
assert.equal(compareVersions('v0.3.2', '0.3.2'), 0);
assert.equal(compareVersions('0.3.10', '0.3.9'), 1, 'numeric, not lexical');
assert.equal(compareVersions('0.4', '0.3.9'), 1);
assert.equal(compareVersions('0.3.2', '0.4.0'), -1);
assert.equal(compareVersions('', '0.1.0'), -1);
assert.equal(compareVersions('1.0.0-beta', '1.0.0'), 0, 'pre-release suffix ignored');
assert.equal(version(), JSON.parse(fs.readFileSync('./package.json', 'utf8')).version, 'version read from package.json');

// --- checkUpdate: update available ---
resetUpdateCache();
let calls = 0;
let lastUrl = '';
const okFetch = (payload) => async (url, init) => {
  calls++;
  lastUrl = String(url);
  assert.equal(init.headers.accept, 'application/vnd.github+json');
  assert.equal(init.signal instanceof AbortSignal, true, 'request carries an abort signal');
  return { ok: true, status: 200, async json() { return payload; } };
};
const release = {
  tag_name: 'v9.9.9',
  html_url: 'https://github.com/W-H0o0/dsh-plugin-gateway/releases/tag/v9.9.9',
  name: 'v9.9.9',
  published_at: '2026-12-27T00:00:00Z',
};
let now = 1_000_000;
const r1 = await checkUpdate({ current: '0.3.2', fetchImpl: okFetch(release), now: () => now });
assert.equal(r1.status, 'update-available');
assert.equal(r1.latest, '9.9.9');
assert.equal(r1.current, '0.3.2');
assert.equal(r1.url, release.html_url);
assert.equal(r1.publishedAt, release.published_at);
assert.equal(calls, 1);
assert.match(lastUrl, /api\.github\.com\/repos\/W-H0o0\/dsh-plugin-gateway\/releases\/latest$/);

// --- cached within TTL, no second network call ---
now += 60_000;
const r2 = await checkUpdate({ current: '0.3.2', fetchImpl: okFetch(release), now: () => now });
assert.equal(calls, 1, 'cached result reused inside TTL');
assert.equal(r2.cached, true);
assert.equal(r2.status, 'update-available');
assert.equal(getCachedUpdate().latest, '9.9.9');

// --- force bypasses cache ---
now += 60_000;
const r3 = await checkUpdate({ current: '0.3.2', force: true, fetchImpl: okFetch({ tag_name: 'v0.3.2' }), now: () => now });
assert.equal(calls, 2);
assert.equal(r3.status, 'up-to-date');
assert.equal(r3.latest, '0.3.2');

// --- TTL expiry triggers a refetch ---
now += 6 * 60 * 60 * 1000 + 1;
const r4 = await checkUpdate({ current: '0.3.2', fetchImpl: okFetch(release), now: () => now });
assert.equal(calls, 3, 'refetch after TTL');
assert.equal(r4.status, 'update-available');

// --- HTTP failure → status error, error text kept, not cached as success ---
resetUpdateCache();
const failHttp = async () => ({ ok: false, status: 503, async json() { return {}; } });
const e1 = await checkUpdate({ current: '0.3.2', fetchImpl: failHttp, now: () => now });
assert.equal(e1.status, 'error');
assert.match(e1.error, /HTTP 503/);
assert.equal(getCachedUpdate().status, 'error', 'error result is cached (so the UI can show it)');

// --- network throw → error, never throws to caller ---
resetUpdateCache();
const throwFetch = async () => { throw new Error('getaddrinfo ENOTFOUND api.github.com'); };
const e2 = await checkUpdate({ current: '0.3.2', fetchImpl: throwFetch, now: () => now });
assert.equal(e2.status, 'error');
assert.match(e2.error, /ENOTFOUND/);

// --- malformed payload → error ---
resetUpdateCache();
const bad = await checkUpdate({ current: '0.3.2', fetchImpl: okFetch({}), now: () => now });
assert.equal(bad.status, 'error');
assert.match(bad.error, /tag_name/);

// --- API rate-limited (403) → falls back to the web /releases/latest redirect ---
resetUpdateCache();
let sawWeb = false;
const fallbackFetch = async (url, init) => {
  if (String(url).includes('api.github.com')) return { ok: false, status: 403, async json() { return { message: 'API rate limit exceeded' }; } };
  sawWeb = true;
  assert.equal(init.redirect, 'manual');
  return {
    ok: false,
    status: 302,
    headers: { get: (k) => (k.toLowerCase() === 'location' ? 'https://github.com/W-H0o0/dsh-plugin-gateway/releases/tag/v9.9.9' : null) },
    async json() { return {}; },
  };
};
const fb = await checkUpdate({ current: '0.3.2', fetchImpl: fallbackFetch, now: () => now });
assert.equal(sawWeb, true, 'web fallback requested after API 403');
assert.equal(fb.status, 'update-available');
assert.equal(fb.latest, '9.9.9');
assert.equal(fb.url, 'https://github.com/W-H0o0/dsh-plugin-gateway/releases/tag/v9.9.9');

// both paths failing → error carries the API error
resetUpdateCache();
const bothFail = async (url) => (String(url).includes('api.github.com')
  ? { ok: false, status: 403, async json() { return {}; } }
  : { ok: false, status: 500, headers: { get: () => null }, async json() { return {}; } });
const bf = await checkUpdate({ current: '0.3.2', fetchImpl: bothFail, now: () => now });
assert.equal(bf.status, 'error');
assert.match(bf.error, /HTTP 403/);

// --- opt-out env disables any network call ---
resetUpdateCache();
process.env.DSH_PLUGIN_GATEWAY_NO_UPDATE_CHECK = '1';
let called = 0;
const d = await checkUpdate({ current: '0.3.2', fetchImpl: async () => { called++; return { ok: true, status: 200, async json() { return release; } }; }, now: () => now });
assert.equal(d.status, 'disabled');
assert.equal(called, 0, 'no network call when disabled');
delete process.env.DSH_PLUGIN_GATEWAY_NO_UPDATE_CHECK;

// --- HTTP route GET /plugin-gateway/api/update ---
resetUpdateCache();
const defs = new Map();
let webHandler = null;
const ctx = {
  registry: { values: () => [] },
  tools: { register(def) { defs.set(def.name, def); }, get(name) { return defs.get(name); }, async execute() { return null; } },
  on() {},
  get(key) {
    if (key === 'webServer') return { register({ handler }) { webHandler = handler; return () => { webHandler = null; }; } };
    return undefined;
  },
};
plugin.apply(ctx);
assert.equal(typeof webHandler, 'function');
async function get(url) {
  let status = 200;
  let raw = '';
  const req = { method: 'GET', url, headers: {}, async *[Symbol.asyncIterator]() {} };
  const res = { writeHead(code) { status = code; }, end(payload) { raw = String(payload || ''); } };
  await webHandler(req, res);
  return { status, json: raw ? JSON.parse(raw) : null };
}
// point the checker at a local stub by monkey-patching global fetch for this test
const realFetch = globalThis.fetch;
globalThis.fetch = async () => ({ ok: true, status: 200, async json() { return release; } });
try {
  const res = await get('/plugin-gateway/api/update');
  assert.equal(res.status, 200);
  assert.equal(res.json.status, 'update-available');
  assert.equal(res.json.latest, '9.9.9');
  assert.equal(res.json.current, version());
} finally {
  globalThis.fetch = realFetch;
}

console.log('V032 OK: release update check (compare, cache TTL, force, failures, opt-out, GET /update route)');
