import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pgw_portable_'));
process.env.DSH_PLUGIN_GATEWAY_STATE = path.join(tmp, 'state.json');
const plugin = await import(new URL('./index.js', import.meta.url).href + '?t=' + Date.now());

const defs = new Map();
const handlers = new Map();
let webHandler = null;
const addTool = (name, props = {}) => defs.set(name, {
  name,
  description: 'acme tool ' + name,
  parameters: { type: 'object', properties: props, required: [] },
  output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }] },
  async execute(args) { return { executed: name, args }; },
});
addTool('acme_alpha', { x: { type: 'string' } });
addTool('acme_beta');
addTool('acme_gamma');
addTool('pwsh', { script: { type: 'string' } });

const ctx = {
  registry: { values: () => [] },
  tools: {
    register(def) { defs.set(def.name, def); },
    get(name) { return defs.get(name); },
    async execute(req) { const d = defs.get(req.name); if (!d) throw new Error('missing ' + req.name); return d.execute(req.arguments, req); },
  },
  on(ev, fn) { handlers.set(ev, fn); },
  get(key) {
    if (key === 'webServer') return { register({ handler }) { webHandler = handler; return () => {}; } };
    return undefined;
  },
};
plugin.apply(ctx);
assert(typeof webHandler === 'function', 'web routes attached');

async function http(method, url, body) {
  let status = 200, raw = '';
  const req = { method, url, body, async *[Symbol.asyncIterator]() {} };
  const res = { writeHead(c) { status = c; }, end(p) { raw = String(p || ''); } };
  await webHandler(req, res);
  return { status, json: JSON.parse(raw) };
}
const assemble = handlers.get('system-prompt/assemble');
const base = () => ({ sections: [{ name: 'x', text: 'keep' }], tools: Array.from(defs.values()).filter(d => !['plugin_inspect', 'plugin_call'].includes(d.name)).map(d => ({ name: d.name, parameters: d.parameters })) });

// A. Fresh state, unknown plugin set -> nothing filtered
const s0 = (await http('GET', '/plugin-gateway/api/state')).json;
assert.equal(s0.enabled, true); assert.equal(s0.configVersion, 1);
let out = await assemble(base(), { agent: { sessionId: 'sess-other' } }, async () => base());
assert.equal(out.tools.length, 4, 'fresh install filters nothing (no mangled builtin hit)');
assert.deepEqual(out.sections, [{ name: 'x', text: 'keep' }]);

// B. Manage an unrelated plugin by name only -> filters just its tools
const m = await http('POST', '/plugin-gateway/api/manage', { plugin: 'acme-suite', tools: ['acme_alpha', 'acme_beta'], mode: 'on-demand', summary: 'acme tools', evidence: 'owner-confirmed' });
assert.equal(m.status, 200); assert.equal(m.json.ok, true);
out = await assemble(base(), { agent: { sessionId: 'sess-other' } }, async () => base());
const names = out.tools.map(t => t.name).sort();
assert.deepEqual(names, ['acme_gamma', 'pwsh'], 'only managed acme tools filtered, others pristine');

// C. inspect + call path works with new plugin's tools
const ins = await defs.get('plugin_inspect').execute({ plugin: 'acme-suite' });
assert(ins.ok === true); assert(ins.actions.length === 2);
const alpha = ins.actions.find(a => a.actionId === 'acme_alpha');
const callRes = await defs.get('plugin_call').execute({ plugin: 'acme-suite', actionId: 'acme_alpha', schemaVersion: alpha.schemaVersion, arguments: { x: 'hi' } });
const cr = JSON.stringify(callRes);
assert(cr.includes('acme_alpha') && cr.includes('executed'), 'plugin_call executes unrelated plugin tool: ' + cr.slice(0, 200));

// D. Unknown/absent builtin plugins stay inert
assert(!out.tools.some(t => t.name === 'acme_alpha'));

// E. Unmanage restores passthrough
const u = await http('POST', '/plugin-gateway/api/unmanage', { plugin: 'acme-suite' });
assert.equal(u.status, 200); assert.equal(u.json.ok, true);
out = await assemble(base(), { agent: { sessionId: 'sess-other' } }, async () => base());
assert.equal(out.tools.length, 4, 'unmanage restores tools');

console.log('PORTABLE OK: fresh-state, arbitrary-plugin manage, inspect/call, filter, unmanage');
fs.rmSync(tmp, { recursive: true, force: true });