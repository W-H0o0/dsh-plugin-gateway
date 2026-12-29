import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// v0.4.0 schema compatibility regression (owner: 溯)
// Covers: type[] / const / anyOf / oneOf / nested required / no default injection
// and the "invalid args never reach the handler" path through plugin_call.

const temp = fs.mkdtempSync(path.join(os.tmpdir(), `dsh-gateway-v040-schema-${process.pid}-`));
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));

const profileDir = path.join(temp, 'profile');
const stateFile = path.join(temp, 'gateway.json');
fs.mkdirSync(profileDir, { recursive: true });
fs.writeFileSync(
  path.join(profileDir, 'package.json'),
  JSON.stringify(
    {
      name: 'dsh-profile-test',
      dependencies: { 'dsh-starpost': '0.1.0', 'dsh-plugin-gateway': 'link:./' },
      dsh: { profile: { bundles: ['dsh-starpost', 'dsh-plugin-gateway'] } },
    },
    null,
    2
  ),
  'utf8'
);

process.env.DSH_PLUGIN_GATEWAY_STATE = stateFile;
process.env.DSH_PROFILE_DIR = profileDir;
process.env.DSH_MARKET_DIR = path.join(temp, 'market');

const { validateArguments, computeSchemaVersion } = await import('./lib/schema.js');

let cases = 0;
function ok(schema, args, label) {
  const r = validateArguments(schema, args);
  assert.equal(r.ok, true, `${label}: expected ok, got ${JSON.stringify(r.errors)}`);
  cases += 1;
}
function bad(schema, args, label) {
  const r = validateArguments(schema, args);
  assert.equal(r.ok, false, `${label}: expected reject`);
  cases += 1;
}

const obj = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });

// --- 1. type as array ---
const tArr = obj({ x: { type: ['string', 'null'] } });
ok(tArr, { x: 'a' }, 'type[] string');
ok(tArr, { x: null }, 'type[] null');
bad(tArr, { x: 1 }, 'type[] number rejected');
bad(tArr, { x: [] }, 'type[] array rejected');
const tArr2 = obj({ x: { type: ['number', 'integer'] } });
ok(tArr2, { x: 1.5 }, 'type[] number ok');
ok(tArr2, { x: 2 }, 'type[] integer ok');
bad(tArr2, { x: '2' }, 'type[] string rejected');

// --- 2. const ---
const tConst = obj({ mode: { const: 'fast' } });
ok(tConst, { mode: 'fast' }, 'const string ok');
bad(tConst, { mode: 'slow' }, 'const string reject');
ok(obj({ n: { const: 0 } }), { n: 0 }, 'const number 0 ok');
bad(obj({ n: { const: 0 } }), { n: 1 }, 'const number 0 reject');
ok(obj({ o: { const: { a: 1, b: 2 } } }), { o: { b: 2, a: 1 } }, 'const object canonical key order');
bad(obj({ o: { const: { a: 1 } } }), { o: { a: 2 } }, 'const object reject');

// --- 3. anyOf ---
const tAny = obj({ v: { anyOf: [{ type: 'string' }, { type: 'number' }] } });
ok(tAny, { v: 'a' }, 'anyOf string');
ok(tAny, { v: 1 }, 'anyOf number');
bad(tAny, { v: true }, 'anyOf bool reject');

// --- 4. oneOf (exactly one) ---
const tOne = obj({ v: { oneOf: [{ type: 'number', minimum: 0 }, { type: 'number', maximum: 10 }] } });
ok(tOne, { v: 20 }, 'oneOf matches exactly one (20)');
bad(tOne, { v: 5 }, 'oneOf matches two -> reject');
bad(tOne, { v: 'x' }, 'oneOf matches none -> reject');

// --- 5. nested required ---
const tNested = {
  type: 'object',
  properties: {
    a: { type: 'object', properties: { b: { type: 'string' } }, required: ['b'], additionalProperties: false },
  },
  required: ['a'],
};
ok(tNested, { a: { b: 'x' } }, 'nested required ok');
bad(tNested, { a: {} }, 'nested required missing b');
bad(tNested, {}, 'top required missing a');

// --- 6. required inside anyOf branch ---
const tAnyReq = obj({
  c: { anyOf: [{ type: 'object', properties: { d: { type: 'string' } }, required: ['d'] }, { type: 'null' }] },
});
ok(tAnyReq, { c: null }, 'anyOf null branch');
ok(tAnyReq, { c: { d: 'x' } }, 'anyOf object branch with required');
bad(tAnyReq, { c: {} }, 'anyOf object branch missing required');

// --- 7. additionalProperties ---
bad(obj({ a: { type: 'string' } }), { a: 'x', extra: 1 }, 'additionalProperties false rejects extra');
ok({ type: 'object', properties: { a: { type: 'string' } } }, { a: 'x', extra: 1 }, 'additionalProperties default allows extra');

// --- 8. no default injection / args untouched ---
const argsIn = { a: 'x' };
const before = JSON.stringify(argsIn);
ok(obj({ a: { type: 'string', default: 'zzz' } }), argsIn, 'default accepted');
assert.equal(JSON.stringify(argsIn), before, 'validateArguments must not mutate args');
assert.equal('a2' in argsIn, false, 'no default injected');

// --- 9. existing semantics still work ---
ok(obj({ n: { type: 'integer' } }), { n: 3 }, 'integer ok');
bad(obj({ n: { type: 'integer' } }), { n: 3.5 }, 'integer rejects float');
ok(obj({ s: { type: 'string', minLength: 2, maxLength: 4 } }), { s: 'abc' }, 'min/maxLength ok');
bad(obj({ s: { type: 'string', minLength: 2, maxLength: 4 } }), { s: 'a' }, 'minLength reject');
bad(obj({ s: { type: 'string', minLength: 2, maxLength: 4 } }), { s: 'abcde' }, 'maxLength reject');
ok(obj({ e: { type: 'string', enum: ['a', 'b'] } }), { e: 'b' }, 'enum ok');
bad(obj({ e: { type: 'string', enum: ['a', 'b'] } }), { e: 'c' }, 'enum reject');
ok(obj({ arr: { type: 'array', items: { type: 'number' }, minItems: 1, maxItems: 2 } }), { arr: [1] }, 'array ok');
bad(obj({ arr: { type: 'array', items: { type: 'number' } } }), { arr: ['x'] }, 'array items reject');

// --- 10. null/undefined args treated as {} ---
ok(obj({}, []), null, 'null args treated as {}');

// --- 11. schemaVersion stability across key order ---
const s1 = computeSchemaVersion({ type: 'object', properties: { a: { type: 'string' }, b: { type: 'number' } } });
const s2 = computeSchemaVersion({ properties: { b: { type: 'number' }, a: { type: 'string' } }, type: 'object' });
assert.equal(s1, s2, 'schemaVersion canonical across key order');

// ================= plugin-level: invalid args never reach handler =================
const { default: plugin } = await import('./index.js');

const defs = new Map();
const handlers = new Map();
let executed = 0;
let webHandler = null;

const ctx = {
  registry: new Map([
    ['f1', { uid: 'f1', name: 'dsh-starpost', state: 'active' }],
    ['f2', { uid: 'f2', name: 'dsh-plugin-gateway', state: 'active' }],
  ]),
  tools: {
    register(def) {
      assert(def?.output?.schema && typeof def?.output?.render === 'function', 'output contract required');
      defs.set(def.name, def);
    },
    get(name) {
      return defs.get(name);
    },
    async execute(req) {
      executed += 1;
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

defs.set('starpost_send', {
  name: 'starpost_send',
  description: 'complex schema tool',
  parameters: {
    type: 'object',
    properties: {
      target: { type: ['string', 'null'] },
      mode: { const: 'fast' },
      value: { anyOf: [{ type: 'string' }, { type: 'number' }] },
      nested: {
        type: 'object',
        properties: { key: { type: 'string' } },
        required: ['key'],
        additionalProperties: false,
      },
    },
    required: ['target', 'mode'],
    additionalProperties: false,
  },
  output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }] },
  async execute(args) {
    return { executed: 'starpost_send', args };
  },
});

plugin.apply(ctx);
assert(typeof webHandler === 'function', 'webServer registered');

async function callHttp(method, url, body) {
  let statusCode = 200;
  let rawOut = '';
  const req = { method, url, body, async *[Symbol.asyncIterator]() {} };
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

const optIn = await callHttp('POST', '/plugin-gateway/api/manage', {
  plugin: 'dsh-starpost',
  tools: ['starpost_send'],
  mode: 'on-demand',
  summary: 'schema regression fixture',
});
assert.equal(optIn.status, 200, `manage must accept fixture plugin: ${JSON.stringify(optIn.json)}`);

const inspectTool = defs.get('plugin_inspect');
const callTool = defs.get('plugin_call');
const inspected = await inspectTool.execute({ plugin: 'dsh-starpost' }, { agent: 'owner' });
const action = inspected.actions.find((a) => a.actionId === 'starpost_send');
assert(action && action.schemaVersion, 'inspect exposes schemaVersion');

// invalid arguments (wrong const / nested required missing) -> INVALID_ARGUMENTS, handler untouched
const badCall = await callTool.execute(
  {
    plugin: 'dsh-starpost',
    actionId: 'starpost_send',
    schemaVersion: action.schemaVersion,
    arguments: { target: 'x', mode: 'slow', nested: {} },
  },
  { agent: 'owner', callId: 'c-v040-bad' }
);
assert.equal(badCall.ok, false, 'invalid args rejected');
assert.equal(badCall.error, 'INVALID_ARGUMENTS');
assert.equal(executed, 0, 'handler must not run on invalid args');

// wrong schemaVersion -> SCHEMA_VERSION_MISMATCH, handler untouched
const verCall = await callTool.execute(
  {
    plugin: 'dsh-starpost',
    actionId: 'starpost_send',
    schemaVersion: 'deadbeef0000',
    arguments: { target: 'x', mode: 'fast' },
  },
  { agent: 'owner', callId: 'c-v040-ver' }
);
assert.equal(verCall.ok, false, 'wrong version rejected');
assert.equal(verCall.error, 'SCHEMA_VERSION_MISMATCH');
assert.equal(executed, 0, 'handler must not run on version mismatch');

// valid arguments using the new constructs -> executes
const goodCall = await callTool.execute(
  {
    plugin: 'dsh-starpost',
    actionId: 'starpost_send',
    schemaVersion: action.schemaVersion,
    arguments: { target: null, mode: 'fast', value: 3, nested: { key: 'k' } },
  },
  { agent: 'owner', callId: 'c-v040-ok' }
);
assert.equal(executed, 1, 'handler runs once on valid args');
assert(String(JSON.stringify(goodCall)).includes('starpost_send'), 'valid call result carries the tool tag');

console.log(`check-v040-schema: ${cases} unit cases + 3 plugin_call cases passed`);
