import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), `dsh-gateway-v03-${process.pid}-`));
const profileDir = path.join(temp, 'profile');
const marketDir = path.join(temp, 'market', 'catalog-served', 'v1');
const localPkgDir = path.join(temp, 'local-starpost');
const stateFile = path.join(temp, 'gateway.json');

fs.mkdirSync(profileDir, { recursive: true });
fs.mkdirSync(marketDir, { recursive: true });
fs.mkdirSync(localPkgDir, { recursive: true });

fs.writeFileSync(
  path.join(localPkgDir, 'package.json'),
  JSON.stringify({ name: 'dsh-starpost', version: '1.2.3', description: 'Local starpost plugin' }),
  'utf8'
);

fs.writeFileSync(
  path.join(profileDir, 'package.json'),
  JSON.stringify(
    {
      name: 'dsh-profile-test',
      dependencies: {
        'dsh-prime-memory': '0.34.0',
        'dsh-starpost': `link:${localPkgDir}`,
        'dsh-unused-dep': '0.1.0',
        'dsh-plugin-gateway': 'link:./',
      },
      dsh: {
        profile: {
          bundles: ['@deepseek-ai/dsh-base', 'dsh-prime-memory', 'dsh-starpost', 'dsh-plugin-gateway'],
        },
      },
    },
    null,
    2
  ),
  'utf8'
);

const marketFile = path.join(marketDir, 'catalog.json');
fs.writeFileSync(
  marketFile,
  JSON.stringify({
    schema: 'dsh-market/catalog-served/v1',
    version: '2026.1226.test',
    data: {
      plugins: [
        {
          name: 'dsh-starpost',
          npm: 'dsh-starpost',
          owner: 'moon',
          version: '1.2.3',
          category: ['tools'],
          description: { zh: '星邮插件' },
        },
        {
          name: 'cool-new-plugin',
          npm: 'dsh-cool-new',
          owner: 'alice',
          version: '0.9.0',
          compatible: true,
          category: ['ui'],
          description: { zh: '未安装的测试市场插件' },
        },
      ],
    },
  }),
  'utf8'
);

process.env.DSH_PLUGIN_GATEWAY_STATE = stateFile;
process.env.DSH_PROFILE_DIR = profileDir;
process.env.DSH_MARKET_DIR = path.join(temp, 'market');

const { default: plugin } = await import('./index.js');
const { computeSchemaVersion } = await import('./lib/schema.js');

const defs = new Map();
const handlers = new Map();
const registryFibers = new Map([
  ['f1', { uid: 'f1', name: 'dsh-prime-memory', state: 'active' }],
  ['f2', { uid: 'f2', name: 'dsh-starpost', state: 'active' }],
  ['f3', { uid: 'f3', name: 'dsh-plugin-gateway', state: 'active' }],
]);
const pipeline = { executions: 0, execReqs: [] };
let webHandler = null;

function addTool(name, parameters, extra = {}) {
  defs.set(name, {
    name,
    parameters,
    description: extra.description || `tool ${name}`,
    ...extra,
    output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }] },
    async execute(args) {
      return { executed: name, args };
    },
  });
}

addTool('pwsh', { type: 'object', properties: { script: { type: 'string' } }, required: ['script'] });
addTool('mcp__mmpl__stats', { type: 'object', properties: {} });
addTool('memory_room_admin', { type: 'object', properties: { room: { type: 'string' } }, required: ['room'] });
addTool('starpost_send', { type: 'object', properties: { to: { type: 'string' } }, required: ['to'] });
addTool('starpost_list', { type: 'object', properties: {} }, { readOnly: true });
addTool('mystery_action', { type: 'object', properties: {} });

const ctx = {
  registry: registryFibers,
  tools: {
    register(def) {
      assert(def?.output?.schema && typeof def?.output?.render === 'function', 'output contract required');
      defs.set(def.name, def);
    },
    get(name) {
      return defs.get(name);
    },
    async execute(req) {
      pipeline.executions += 1;
      pipeline.execReqs.push(req);
      const d = defs.get(req.name);
      if (!d) throw new Error('missing tool');
      return d.execute(req.arguments, req);
    },
  },
  on(ev, fn) {
    handlers.set(ev, fn);
  },
  get(key) {
    if (key === 'webServer') {
      return {
        register({ handler }) {
          webHandler = handler;
          return () => {
            webHandler = null;
          };
        },
      };
    }
    return undefined;
  },
};

const api = plugin.apply(ctx);
assert(typeof webHandler === 'function', 'webServer registered via ctx.get("webServer")');

async function callHttp(method, url, body) {
  let statusCode = 200;
  let rawOut = '';
  const req = {
    method,
    url,
    body,
    async *[Symbol.asyncIterator]() {},
  };
  const res = {
    writeHead(code) {
      statusCode = code;
    },
    end(payload) {
      rawOut = String(payload || '');
    },
  };
  await webHandler(req, res);
  return { status: statusCode, json: JSON.parse(rawOut) };
}

// 1. Run assemble BEFORE manual opt-in: newly discovered dsh-starpost MUST remain passthrough (not auto-managed)
const assemble = handlers.get('system-prompt/assemble');
const makeBase = () => ({
  sections: [{ name: 'dsh-purge', text: 'keep-me' }],
  tools: Array.from(defs.values())
    .filter((d) => !['plugin_inspect', 'plugin_call'].includes(d.name))
    .map((d) => ({ name: d.name, parameters: d.parameters, readOnly: d.readOnly })),
});
const out1 = await assemble(makeBase(), { agent: { sessionId: 'sess-alpha' } }, async () => makeBase());
assert.deepEqual(out1.sections, [{ name: 'dsh-purge', text: 'keep-me' }], 'sections untouched');
assert(out1.tools.some((t) => t.name === 'starpost_send'), 'newly discovered plugin stays passthrough by default');
assert(out1.tools.some((t) => t.name === 'mystery_action'), 'unknown tool stays passthrough by default');
assert(!out1.tools.some((t) => t.name === 'memory_room_admin'), 'builtin on-demand plugin hidden as before');

// 2. Three-collection separation + market NOT auto-loaded on GET /discovery
const discRes = await callHttp('GET', '/plugin-gateway/api/discovery');
assert.equal(discRes.status, 200);
const disc = discRes.json;
assert.equal(disc.version, JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version, 'version dynamically read from package.json');
assert.equal(disc.publicOwnerApiStatus, 'unverified-no-public-api', 'honest owner API status');
assert.equal(disc.runningFibers.length, 3, 'runningFibers separated');
assert.equal(disc.installedPackages.length, 5, 'installedPackages includes deps + bundle-only');
assert.equal(disc.bundlesCount, 4);
assert.equal(disc.dependenciesCount, 4);
assert.equal(disc.marketMeta, null, 'market catalog MUST NOT load automatically before manual refresh');

const starPkg = disc.installedPackages.find((p) => p.name === 'dsh-starpost');
assert(starPkg && starPkg.inBundles && starPkg.installedVersion === '1.2.3' && !starPkg.managed && starPkg.mode === 'unmanaged');
const unusedPkg = disc.installedPackages.find((p) => p.name === 'dsh-unused-dep');
assert(unusedPkg && !unusedPkg.inBundles && unusedPkg.inDependencies && !unusedPkg.managed);
assert(disc.unmanagedCandidates.some((c) => c.plugin === 'dsh-starpost'), 'unmanaged bundle listed as candidate');

// 3. Honest attribution + unknown readOnly + candidate-only NOT auto-managed
const inv = disc.toolInventory;
const tStarSend = inv.find((t) => t.name === 'starpost_send');
const tStarList = inv.find((t) => t.name === 'starpost_list');
const tMystery = inv.find((t) => t.name === 'mystery_action');
const tMcp = inv.find((t) => t.name === 'mcp__mmpl__stats');
const tPwsh = inv.find((t) => t.name === 'pwsh');
const tMem = inv.find((t) => t.name === 'memory_room_admin');

assert.equal(tStarSend.owner, 'unknown', 'prefix heuristic keeps owner=unknown');
assert.equal(tStarSend.candidateOwner, 'dsh-starpost', 'prefix heuristic fills candidateOwner');
assert.equal(tStarSend.evidence, 'prefix-candidate');
assert.equal(tStarSend.confidence, 'candidate-only');
assert.equal(tStarSend.readOnly, 'unknown', 'undeclared readOnly MUST be unknown');
assert.equal(tStarSend.managed, false);
assert.equal(tStarSend.sessionScope, 'sess-alpha');
assert.equal(tStarSend.phase, 'pre-filter');

assert.equal(tStarList.readOnly, 'read-only', 'explicit readOnly=true recognized');
assert.equal(tMystery.owner, 'unknown');
assert.equal(tMystery.candidateOwner, null);
assert.equal(tMystery.evidence, 'none');
assert.equal(tMcp.owner, 'mcp:mmpl');
assert.equal(tMcp.protected, true);
assert.equal(tPwsh.owner, 'host-core');
assert.equal(tPwsh.protected, true);
assert.equal(tMem.owner, 'dsh-prime-memory');
assert.equal(tMem.confidence, 'confirmed');
assert.equal(tMem.managed, true);

// 4. Market catalog manual refresh ONLY + search + graceful unavailable
const mktRes = await callHttp('POST', '/plugin-gateway/api/discovery/market-refresh', { q: 'cool', limit: 20 });
assert.equal(mktRes.status, 200);
assert.equal(mktRes.json.status, 'ok');
assert.equal(mktRes.json.totalCount, 2);
assert.equal(mktRes.json.returnedCount, 1);
assert.equal(mktRes.json.items[0].name, 'dsh-cool-new');
assert.equal(mktRes.json.items[0].installed, false);
assert(mktRes.json.dataNotice.includes('untrusted data'));

// Verify missing market directory degrades gracefully
const prevMarketDir = process.env.DSH_MARKET_DIR;
process.env.DSH_MARKET_DIR = path.join(temp, 'does-not-exist');
const missingMkt = await callHttp('POST', '/plugin-gateway/api/discovery/market-refresh', {});
assert.equal(missingMkt.status, 200);
assert.equal(missingMkt.json.status, 'unavailable');
assert.deepEqual(missingMkt.json.items, []);
process.env.DSH_MARKET_DIR = prevMarketDir;

// 5. Protected/MCP/gateway-self rejection on POST /manage
for (const bad of [
  { plugin: 'dsh-starpost', tools: ['pwsh'] },
  { plugin: 'dsh-starpost', tools: ['plugin_inspect'] },
  { plugin: 'dsh-starpost', tools: ['plugin_call'] },
  { plugin: 'dsh-starpost', tools: ['mcp__mmpl__stats'] },
  { plugin: 'dsh-starpost', tools: ['schedule_create'] },
  { plugin: 'dsh-plugin-gateway', tools: ['starpost_send'] },
  { plugin: 'dsh-starpost', tools: [] },
]) {
  const r = await callHttp('POST', '/plugin-gateway/api/manage', bad);
  assert.equal(r.status, 400, `must reject invalid manage payload: ${JSON.stringify(bad)}`);
}

// 6. Owner explicit opt-in manage -> assemble hides tools, inspect & call execute via host pipeline
const optInRes = await callHttp('POST', '/plugin-gateway/api/manage', {
  plugin: 'dsh-starpost',
  tools: ['starpost_send', 'starpost_list'],
  readOnlyTools: ['starpost_list'],
  mode: 'on-demand',
  summary: 'Starpost owner-confirmed',
});
assert.equal(optInRes.status, 200);
assert.equal(optInRes.json.ok, true);

const out2 = await assemble(makeBase(), { agent: { sessionId: 'sess-alpha' } }, async () => makeBase());
assert(!out2.tools.some((t) => t.name === 'starpost_send'), 'opted-in plugin hidden in on-demand');
assert(!out2.tools.some((t) => t.name === 'starpost_list'), 'opted-in readOnly tool hidden in on-demand');

const stAfter = (await callHttp('GET', '/plugin-gateway/api/state')).json;
const starRow = stAfter.pluginRows.find((r) => r.plugin === 'dsh-starpost');
assert(starRow && starRow.customManaged === true && starRow.registeredCount === 2 && starRow.removedCount === 2);
assert.equal(starRow.readOnlyRegistered, 1);
assert.equal(starRow.unknownRegistered, 1, 'undeclared write tool counted as unknownRegistered');
assert(starRow.schemaBytes > 0, 'schemaBytes tracked');

const inspectTool = defs.get('plugin_inspect');
const callTool = defs.get('plugin_call');
const inspected = await inspectTool.execute({ plugin: 'dsh-starpost' }, { agent: 'owner' });
assert.equal(inspected.ok, true);
assert.equal(inspected.actions.length, 2);
const sendAction = inspected.actions.find((a) => a.actionId === 'starpost_send');
assert.equal(sendAction.readOnly, 'unknown');

const callOut = await callTool.execute(
  {
    plugin: 'dsh-starpost',
    actionId: 'starpost_send',
    schemaVersion: sendAction.schemaVersion,
    arguments: { to: 'susu' },
  },
  { agent: 'owner', callId: 'c-v03-1' }
);
assert(String(callOut?.header ?? JSON.stringify(callOut)).includes('[plugin_call -> dsh-starpost/starpost_send (starpost_send) @v:'));
assert.equal(pipeline.executions, 1);

// 7. Uninstall / reload live update: remove fiber & tool -> discovery and assemble reflect immediately
registryFibers.delete('f2');
defs.delete('starpost_send');
const discAfterUnload = (await callHttp('GET', '/plugin-gateway/api/discovery')).json;
assert(!discAfterUnload.runningFibers.some((f) => f.name === 'dsh-starpost'), 'unloaded fiber immediately removed');
await assemble(makeBase(), { agent: { sessionId: 'sess-alpha' } }, async () => makeBase());
const stReloaded = (await callHttp('GET', '/plugin-gateway/api/state')).json;
assert.equal(
  stReloaded.pluginRows.find((r) => r.plugin === 'dsh-starpost').registeredCount,
  1,
  'removed tool immediately reflected in registeredCount'
);

// 8. Unmanage restores passthrough immediately
const unmRes = await callHttp('POST', '/plugin-gateway/api/unmanage', { plugin: 'dsh-starpost' });
assert.equal(unmRes.status, 200);
const out3 = await assemble(makeBase(), { agent: { sessionId: 'sess-alpha' } }, async () => makeBase());
assert(out3.tools.some((t) => t.name === 'starpost_list'), 'unmanaged plugin restored to passthrough immediately');

// 9. Corrupt state file still forces enabled=false + loadError (offline fail-safe)
const badStateFile = path.join(temp, 'corrupt-gateway.json');
fs.writeFileSync(badStateFile, '{not valid json', 'utf8');
process.env.DSH_PLUGIN_GATEWAY_STATE = badStateFile;
const badState = api.getState();
assert.equal(badState.enabled, false, 'corrupt state MUST force enabled=false');
assert(typeof badState.loadError === 'string' && badState.loadError.length > 0, 'loadError surfaced');

// 10. client.js syntax + __ModuleLoader__ registration smoke test
const clientSrc = fs.readFileSync(new URL('./client.js', import.meta.url), 'utf8');
let registeredMod = null;
const sandbox = {
  window: {
    __ModuleLoader__: {
      load(mod) {
        registeredMod = mod;
      },
    },
  },
  document: undefined,
};
vm.runInNewContext(clientSrc, sandbox);
assert.equal(registeredMod?.id, 'dsh-plugin-gateway', 'client.js registers module cleanly');
const fakeReact = {
  createElement: (...args) => ({ args }),
  useState: (v) => [v, () => {}],
  useEffect: () => {},
  useCallback: (fn) => fn,
};
const built = registeredMod.factory((id) => (id === 'react' ? fakeReact : null));
assert.deepEqual([...built.inject], ['slots']);
const slots = [];
built.apply({
  slots: {
    inject(_name, fn) {
      fn();
    },
    register(meta, comp) {
      slots.push({ meta, comp });
    },
  },
});
assert(slots.some((s) => s.meta.name === 'main' && s.meta.key === 'plugin-gateway'), 'main panel slot registered');
assert(
  slots.some((s) => s.meta.name === 'sidebar.panellist' && s.meta.id === 'plugin-gateway'),
  'sidebar slot registered'
);

fs.rmSync(temp, { recursive: true, force: true });
console.log('dsh-plugin-gateway v0.3.0 check: 10/10 scenarios passed (3-collection discovery, honest attribution, opt-in manage/unmanage, unload refresh, corrupt fail-safe, client smoke)');
