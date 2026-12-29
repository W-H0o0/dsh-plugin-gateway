import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const stateFile = path.join(os.tmpdir(), `dsh-plugin-gateway-check-${process.pid}.json`);
try { fs.unlinkSync(stateFile); } catch {}
process.env.DSH_PLUGIN_GATEWAY_STATE = stateFile;

const { default: plugin } = await import('./index.js');
const { computeSchemaVersion } = await import('./lib/schema.js');
const { updateConfig, getState } = await import('./lib/config.js');

const defs = new Map();
const handlers = new Map();
const pipeline = { pre: 0, post: 0, saveToken: 0, executions: 0, execReqs: [] };
let directCalls = 0;

function addTool(name, parameters, description = 'test tool') {
  defs.set(name, {
    name,
    parameters,
    description,
    output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }] },
    async execute() {
      directCalls++;
      return { inner: name };
    },
  });
}

addTool('memory_room_admin', { type: 'object', properties: { room: { type: 'string' } }, required: ['room'], additionalProperties: false });
addTool('memory_search', { type: 'object', properties: { q: { type: 'string' } }, required: ['q'], additionalProperties: false });
addTool('memory_write', { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false });
addTool('pwsh', { type: 'object', properties: { script: { type: 'string' } }, required: ['script'], additionalProperties: false });
addTool('mcp__mmpl__memory_stats', { type: 'object', properties: {}, additionalProperties: false });
addTool('labnana_estimate_credits', { type: 'object', properties: {}, additionalProperties: false });
addTool('labnana_generate_image', { type: 'object', properties: { prompt: { type: 'string', minLength: 1 } }, required: ['prompt'], additionalProperties: false });

const ctx = {
  tools: {
    // Enforce real DSH dsh-tools:2974-2979 contract: output { schema, render } MUST exist
    register(def) {
      if (!def?.output || !def.output.schema || typeof def.output.render !== 'function') {
        throw new TypeError(`tool "${def?.name}" must declare output { schema, render }`);
      }
      const rendered = def.output.render({}, { ok: true });
      assert(Array.isArray(rendered) && rendered[0]?.type === 'text', `tool "${def.name}" render must return text blocks`);
      defs.set(def.name, def);
    },
    get(name, agent) {
      if (agent === 'subagent-denied' && name === 'memory_room_admin') return undefined;
      return defs.get(name);
    },
    async execute(req) {
      pipeline.pre++;
      pipeline.saveToken++;
      pipeline.execReqs.push(req);
      const d = defs.get(req.name);
      if (!d) throw new Error('missing');
      pipeline.executions++;
      const out = await d.execute(req.arguments, req);
      pipeline.post++;
      return out;
    },
  },
  on(event, fn) { handlers.set(event, fn); },
  get() { return undefined; },
  webServer: undefined,
};

plugin.apply(ctx);
assert(defs.has('plugin_inspect') && defs.has('plugin_call'), 'both gateway tools registered with valid output contract');

// 1. Coexistence with dsh-purge waterfall + order preservation + savedBytes > 0 + passthrough rollback
const assemble = handlers.get('system-prompt/assemble');
assert(assemble, 'assemble hook registered');
const base = {
  sections: [{ name: 'dsh-purge', text: 'preserved-section' }],
  tools: [
    { name: 'memory_room_admin', parameters: defs.get('memory_room_admin').parameters },
    { name: 'memory_search', parameters: defs.get('memory_search').parameters },
    { name: 'memory_write', parameters: defs.get('memory_write').parameters },
    { name: 'pwsh', parameters: defs.get('pwsh').parameters },
    { name: 'mcp__mmpl__memory_stats', parameters: defs.get('mcp__mmpl__memory_stats').parameters },
    { name: 'labnana_estimate_credits', parameters: defs.get('labnana_estimate_credits').parameters },
    { name: 'unknown_tool', parameters: {} },
  ],
};
updateConfig({ preset: 'pilot-safe', enabled: true });
const assembled = await assemble(base, {}, async () => base);
assert.deepEqual(assembled.sections, base.sections, 'sections untouched');
assert.deepEqual(
  assembled.tools.map((t) => t.name),
  ['memory_search', 'memory_write', 'pwsh', 'mcp__mmpl__memory_stats', 'unknown_tool'],
  'protected tools + order preserved'
);
assert(getState().telemetry.lastAssemble.savedBytes > 0, 'savedBytes recorded positively');

// Master kill-switch passthrough
updateConfig({ enabled: false });
const passthrough = await assemble(base, {}, async () => base);
assert.equal(passthrough.tools.length, base.tools.length, 'passthrough restores exposure');
updateConfig({ enabled: true });

// 2 & 3. plugin_inspect per-agent permission isolation + off exclusion
const inspect = defs.get('plugin_inspect');
const catOwner = await inspect.execute({}, { agent: 'owner' });
assert(catOwner.ok && catOwner.plugins.some((p) => p.plugin === 'dsh-prime-memory' && p.visibleToolCount === 1));
const catDenied = await inspect.execute({}, { agent: 'subagent-denied' });
assert(!catDenied.plugins.some((p) => p.plugin === 'dsh-prime-memory'), 'denied agent does not see 0-visible plugin');
const deniedDetail = await inspect.execute({ plugin: 'dsh-prime-memory' }, { agent: 'subagent-denied' });
assert(!deniedDetail.actions.some((a) => a.toolName === 'memory_room_admin'), 'denied tool not leaked');

// 4 & 5. off hard-rejection (inspect + execution) & pre-execution validation (missing args / stale / hot-reload)
const call = defs.get('plugin_call');
const labVer = computeSchemaVersion(defs.get('labnana_estimate_credits').parameters);
updateConfig({ plugins: { 'dsh-labnana': 'off' } });
assert.deepEqual(await inspect.execute({ plugin: 'dsh-labnana' }, { agent: 'owner' }), { ok: false, error: 'PLUGIN_OFF_OR_UNKNOWN' });
assert.deepEqual(
  await call.execute({ plugin: 'dsh-labnana', actionId: 'labnana_estimate_credits', schemaVersion: labVer, arguments: {} }, { agent: 'owner' }),
  { ok: false, error: 'PLUGIN_OFF_OR_UNKNOWN' }
);
assert.equal(pipeline.executions, 0, 'off plugin zero executions');

const memVer = computeSchemaVersion(defs.get('memory_room_admin').parameters);
const badArgs = await call.execute({ plugin: 'dsh-prime-memory', actionId: 'memory_room_admin', schemaVersion: memVer, arguments: {} }, { agent: 'owner', callId: 'c1' });
assert.equal(badArgs.error, 'INVALID_ARGUMENTS');
assert.equal(pipeline.executions, 0);

const staleVer = await call.execute({ plugin: 'dsh-prime-memory', actionId: 'memory_room_admin', schemaVersion: '000000000000', arguments: { room: 'x' } }, { agent: 'owner' });
assert.equal(staleVer.error, 'SCHEMA_VERSION_MISMATCH');
assert.equal(pipeline.executions, 0);

// Hot-reloaded schema invalidates old schemaVersion immediately
defs.set('memory_room_admin', {
  ...defs.get('memory_room_admin'),
  parameters: { type: 'object', properties: { room: { type: 'string' }, scope: { type: 'string' } }, required: ['room', 'scope'], additionalProperties: false },
});
const hotMismatch = await call.execute({ plugin: 'dsh-prime-memory', actionId: 'memory_room_admin', schemaVersion: memVer, arguments: { room: 'x' } }, { agent: 'owner' });
assert.equal(hotMismatch.error, 'SCHEMA_VERSION_MISMATCH');
assert.equal(pipeline.executions, 0);

// 6. Read-only & write actions execute strictly through ctx.tools.execute pipeline + parent forwarding rules
updateConfig({ plugins: { 'dsh-labnana': 'on-demand' } });
const readOut = await call.execute({ plugin: 'dsh-labnana', actionId: 'labnana_estimate_credits', schemaVersion: labVer, arguments: {} }, { agent: 'owner', callId: 'c2' });
assert(String(readOut?.header ?? JSON.stringify(readOut)).includes('[plugin_call -> dsh-labnana/labnana_estimate_credits (labnana_estimate_credits) @v:'));
assert.equal('parent' in pipeline.execReqs[0], false, 'native call must NOT fabricate parent');

const writeVer = computeSchemaVersion(defs.get('labnana_generate_image').parameters);
const writeOut = await call.execute({ plugin: 'dsh-labnana', actionId: 'labnana_generate_image', schemaVersion: writeVer, arguments: { prompt: 'cat' } }, { agent: 'owner', callId: 'c3', parent: 'outer-ptc' });
assert(JSON.stringify(writeOut).includes('labnana_generate_image'));
assert.equal(pipeline.execReqs[1].parent, 'outer-ptc', 'nested call forwards existing exec.parent');
assert.equal(pipeline.executions, 2);
assert.equal(directCalls, 2);
assert.equal(pipeline.pre, 2);
assert.equal(pipeline.post, 2);
assert.equal(pipeline.saveToken, 2);

// 7. Read-only llm/stream observer passes through next() and parses multi-provider raw usage + unmeasured
const onStream = handlers.get('llm/stream');
let nextCalled = 0;
async function* fakeDeepSeekRawStream() {
  yield { type: 'delta', text: 'hi' };
  yield { type: 'done', usage: { prompt_cache_hit_tokens: 320, cache_creation_input_tokens: 40 } };
}
const w1 = onStream({ tools: [{ name: 'pwsh' }] }, () => { nextCalled++; return fakeDeepSeekRawStream(); });
const chunks1 = [];
for await (const c of w1) chunks1.push(c);
assert.equal(nextCalled, 1);
assert.equal(chunks1.length, 2);

async function* fakeOpenAIRawStream() {
  yield { type: 'done', usage: { prompt_tokens_details: { cached_tokens: 99 } } };
}
const w2 = onStream({ tools: [{ name: 'pwsh' }] }, () => { nextCalled++; return fakeOpenAIRawStream(); });
for await (const _ of w2) {}

async function* fakeNoUsageStream() {
  yield { type: 'done' };
}
const w3 = onStream({ tools: [] }, () => { nextCalled++; return fakeNoUsageStream(); });
for await (const _ of w3) {}
assert.equal(nextCalled, 3);

const rows = Object.values(getState().telemetry.baselines).flat();
assert(rows.some((r) => r.cacheReadTokens === 320 && r.cacheWriteTokens === 40), 'parsed DeepSeek raw cache fields');
assert(rows.some((r) => r.cacheReadTokens === 99 && r.cacheWriteTokens === 'unmeasured'), 'parsed OpenAI cached_tokens & unmeasured write');
assert(rows.some((r) => r.cacheReadTokens === 'unmeasured' && r.cacheWriteTokens === 'unmeasured'), 'honestly marked unmeasured when absent');

console.log('dsh-plugin-gateway check: 7/7 scenarios passed (output contract, parent rule, multi-provider usage)');
fs.unlinkSync(stateFile);
