import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-gateway-v031-'));
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));
process.env.USERPROFILE = temp;
process.env.HOME = temp;
assert.equal(os.homedir(), temp, 'the test home must be isolated before resolving profile paths');
delete process.env.DSH_PLUGIN_GATEWAY_STATE;
delete process.env.DSH_PROFILE_DIR;
delete process.env.DSH_PROFILE;
process.env.DSH_MARKET_DIR = path.join(temp, 'market');

const { statePath, loadState, saveState, updateConfig, recordBaseline, recordCall } = await import('./lib/config.js');
const readState = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const desktop = path.join(temp, '.dsh', 'plugin-gateway.json');
const web = path.join(temp, '.dsh', 'plugin-gateway.web.json');
assert.equal(statePath(), desktop);
updateConfig({ enabled: true, plugins: { desktopOnly: 'always' } });
process.env.DSH_PROFILE = 'web';
assert.equal(statePath(), web);
updateConfig({ enabled: false });
assert.equal(readState(web).enabled, false);
assert.equal(readState(web).plugins.desktopOnly, undefined);
process.env.DSH_PROFILE = 'desktop';
assert.equal(loadState().enabled, true);
assert.equal(readState(desktop).plugins.desktopOnly, 'always');
delete process.env.DSH_PROFILE;
process.env.DSH_PROFILE_DIR = path.join(temp, 'profiles', 'web');
assert.equal(statePath(), web);
assert.equal(loadState().enabled, false);
process.env.DSH_PROFILE = 'custom /name';
assert.match(path.basename(statePath()), /^plugin-gateway\.custom[a-zA-Z0-9._-]*name\.json$/);

const stateFile = path.join(temp, 'gateway.json');
process.env.DSH_PLUGIN_GATEWAY_STATE = stateFile;
process.env.DSH_PROFILE_DIR = path.join(temp, 'profile');
fs.mkdirSync(process.env.DSH_PROFILE_DIR, { recursive: true });
assert.equal(statePath(), stateFile);
fs.writeFileSync(stateFile, JSON.stringify({
  telemetry: { lastAssemble: { scope: 'old', at: 'old', toolInventory: [{ name: 'legacy-bloat' }] } },
}));
assert.deepEqual(loadState().telemetry.lastAssemble, { scope: 'old', at: 'old' });
saveState();
assert.deepEqual(readState(stateFile).telemetry.lastAssemble, { scope: 'old', at: 'old' });

// Force an mtime change without relying on timer resolution or sleeps.
function editExternally(edit) {
  const disk = readState(stateFile);
  edit(disk);
  const time = new Date(fs.statSync(stateFile).mtimeMs + 5000);
  fs.writeFileSync(stateFile, JSON.stringify(disk));
  fs.utimesSync(stateFile, time, time);
}
editExternally((s) => {
  s.enabled = false;
  s.plugins.external = 'always';
  s.configVersion = 15;
  s.telemetry.call.ok = 7;
});
updateConfig({ enabled: true, plugins: { local: 'off' } });
const merged = readState(stateFile);
assert.equal(merged.enabled, true, 'an explicit patch wins even if it matched the stale cache');
assert.equal(merged.plugins.external, 'always');
assert.equal(merged.plugins.local, 'off');
assert.equal(merged.configVersion, 16);
editExternally((s) => {
  s.plugins.external = 'on-demand';
  s.telemetry.call.ok += 2;
});
recordCall('ok');
assert.equal(readState(stateFile).plugins.external, 'on-demand');
assert.equal(readState(stateFile).telemetry.call.ok, 10);
loadState().telemetry.baselines.raw = Array.from({ length: 100 }, (_, toolsCount) => ({ toolsCount }));
saveState();
editExternally((s) => {
  s.telemetry.baselines.raw.shift();
  s.telemetry.baselines.raw.push({ toolsCount: 100 });
});
recordBaseline('raw', { toolsCount: 101 });
const rows = readState(stateFile).telemetry.baselines.raw;
assert.equal(rows.length, 100);
assert.deepEqual(rows.slice(-2).map((row) => row.toolsCount), [100, 101]);

const { default: plugin } = await import('./index.js');
const defs = new Map();
const handlers = new Map();
let webHandler = null;
let inner;
const parameters = { type: 'object', properties: {} };
defs.set('sample_action', { name: 'sample_action', parameters });

const ctx = {
  registry: { values: () => [] },
  tools: {
    register(def) { defs.set(def.name, def); },
    get(name) { return defs.get(name); },
    async execute(req) {
      assert.equal(req.name, 'sample_action');
      return inner;
    },
  },
  on(ev, fn) { handlers.set(ev, fn); },
  get(key) {
    if (key === 'webServer') return { register({ handler }) { webHandler = handler; return () => { webHandler = null; }; } };
    return undefined;
  },
};
plugin.apply(ctx);
assert.equal(typeof webHandler, 'function');

async function http(method, url, body, headers = {}) {
  let status = 200;
  let raw = '';
  const req = { method, url, body, headers, async *[Symbol.asyncIterator]() {} };
  const res = { writeHead(code) { status = code; }, end(payload) { raw = String(payload || ''); } };
  await webHandler(req, res);
  return { status, json: raw ? JSON.parse(raw) : null };
}

const api = '/plugin-gateway/api';
const discovery = async () => (await http('GET', `${api}/discovery`)).json;
const startup = await discovery();
assert.deepEqual(startup.toolInventory, []);
assert.equal(startup.sampledAt, null);
assert.equal(startup.sampledScope, null);
const jsonHeaders = { 'content-type': 'application/json; charset=utf-8' };
const managed = await http('POST', `${api}/manage`, { plugin: 'v031-custom', tools: ['sample_action'] }, jsonHeaders);
assert.equal(managed.status, 200);
const assemble = handlers.get('system-prompt/assemble');
let serializations = 0;
const tool = { name: 'sample_action', parameters, description: 'sample' };
Object.defineProperty(tool, 'toJSON', { value() { serializations++; return { ...this }; } });
const base = { tools: [tool, { name: 'passthrough' }] };
const sample = (sessionId) => assemble(base, { agent: { sessionId } }, async () => base);
const filtered = await sample('first');
await sample('latest');
assert.equal(serializations, 1, 'reuse measured bytes across the inventory, totals, and unchanged turns');
const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
const latest = await discovery();
const last = readState(stateFile).telemetry.lastAssemble;
assert.equal(Object.hasOwn(last, 'toolInventory'), false);
assert.deepEqual(latest.toolInventory.map((t) => t.name), ['sample_action', 'passthrough']);
assert.equal(latest.sampledScope, 'latest');
assert.equal(latest.sampledAt, last.at);
assert.equal(latest.sampledPhase, 'pre-filter');
assert.equal(latest.sampledConfigVersion, last.configVersion);
assert.equal(last.beforeBytes, bytes([{ ...tool }, base.tools[1]]));
assert.equal(last.afterBytes, bytes(filtered.tools));
assert.equal(last.byPlugin['v031-custom'].schemaBytes, latest.toolInventory[0].bytes);
tool.description = 'a longer description';
await sample('description');
assert.equal((await discovery()).toolInventory[0].bytes, bytes({ ...tool }));
parameters.properties.extra = { type: 'string' };
await sample('schema');
assert.equal((await discovery()).toolInventory[0].bytes, bytes({ ...tool }));

const inspected = await defs.get('plugin_inspect').execute({ plugin: 'v031-custom' });
const { actionId, schemaVersion } = inspected.actions[0];
const call = defs.get('plugin_call');
const invoke = () => call.execute({ plugin: 'v031-custom', actionId, schemaVersion, arguments: {} });
const tag = `[plugin_call -> v031-custom/sample_action (sample_action) @v:${schemaVersion}]`;
const text = (value) => ({ type: 'text', text: value });
inner = { inner: 'structured-value', nested: { count: 42 } };
const structured = await invoke();
assert.deepEqual(structured.result, inner);
assert.equal(structured.header, tag);
const readable = `${tag}\n${JSON.stringify(inner, null, 2)}`;
assert.equal(`${structured.header}\n${JSON.stringify(structured.result, null, 2)}`, readable);
assert.deepEqual(call.output.render({}, structured), [text(readable)]);
const blocks = [
  { type: 'image', data: 'abc', mimeType: 'image/png' },
  { type: 'audio', data: 'xyz', mimeType: 'audio/wav' },
  { type: 'resource', resource: { uri: 'sample://resource' } },
  text('caption'),
];
for (inner of [blocks, { content: blocks, details: { count: 4 } }]) {
  const rich = await invoke();
  assert.deepEqual(rich.result, inner);
  assert.deepEqual(call.output.render({}, rich), [text(tag), ...blocks]);
}
inner = 'plain text';
const plain = await invoke();
assert.equal(plain, `${tag}\nplain text`);
assert.deepEqual(call.output.render({}, plain), [text(plain)]);

const post = (route, headers, body = { enabled: false }) => http('POST', api + route, body, headers);
const forbidden = { status: 403, json: { ok: false, error: 'FORBIDDEN_ORIGIN' } };
const unsupported = { status: 415, json: { ok: false, error: 'UNSUPPORTED_CONTENT_TYPE' } };
const beforeDenied = fs.readFileSync(stateFile, 'utf8');
for (const route of ['/toggle', '/plugin-mode', '/preset', '/manage', '/unmanage', '/discovery/refresh', '/discovery/market-refresh']) {
  assert.deepEqual(await post(route, { ...jsonHeaders, origin: 'https://evil.example' }), forbidden);
  assert.deepEqual(await post(route, { ...jsonHeaders, referer: 'https://evil.example/page' }), forbidden);
  assert.deepEqual(await post(route, { 'content-type': 'text/plain' }), unsupported);
}
assert.deepEqual(await post('/toggle', { origin: 'http://localhost.example' }), forbidden);
assert.deepEqual(await post('/toggle', { origin: 'http://localhost/page' }), forbidden);
assert.deepEqual(await post('/toggle', { 'content-type': 'application/x-www-form-urlencoded' }), unsupported);
assert.equal(fs.readFileSync(stateFile, 'utf8'), beforeDenied, 'rejected requests must not modify state');
for (const headers of [
  { origin: 'http://127.0.0.1:28854' }, { origin: 'dsh-app://app' }, { origin: 'app://host' },
  { origin: 'file://' }, { origin: 'https://[::1]:1234' }, { referer: 'http://localhost:28854/panel' }, {},
]) {
  const response = await post('/toggle', { ...headers, ...jsonHeaders }, { enabled: true });
  assert.equal(response.status, 200);
  assert.equal(response.json.enabled, true);
}
assert.equal((await http('POST', api + '/discovery/refresh')).status, 200);
for (const route of ['/state', '/baseline', '/discovery']) {
  assert.equal((await http('GET', api + route, undefined, { origin: 'https://evil.example' })).status, 200);
}

console.log('V031 OK: memory-only inventory, memoized bytes, profile isolation + mtime merge, structured/rich plugin_call, POST guards');
