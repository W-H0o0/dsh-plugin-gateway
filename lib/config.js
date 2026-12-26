import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  PRESETS,
  BUILTIN_MANIFESTS,
  listManifests,
  setCustomManifests,
  validateManageableTools,
} from './registry.js';

const statePath = () =>
  process.env.DSH_PLUGIN_GATEWAY_STATE || path.join(os.homedir(), '.dsh', 'plugin-gateway.json');

const MODES = ['always', 'on-demand', 'off'];
const BUILTIN_NAMES = new Set(BUILTIN_MANIFESTS.map((m) => m.plugin));

let pkgVersion = null;
export function version() {
  if (pkgVersion !== null) return pkgVersion;
  try {
    const raw = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    pkgVersion = typeof raw.version === 'string' && raw.version ? raw.version : '0.0.0';
  } catch {
    pkgVersion = '0.0.0';
  }
  return pkgVersion;
}

const defaults = () => ({
  enabled: true,
  preset: 'pilot-safe',
  plugins: { ...PRESETS['pilot-safe'] },
  managedCustom: {},
  configVersion: 1,
  telemetry: {
    assembles: 0,
    savedSchemaBytes: 0,
    savedEstTokens: 0,
    lastAssemble: null,
    inspect: 0,
    call: { ok: 0, rejected: 0, versionMismatch: 0, invalidArgs: 0 },
    baselines: { raw: [], 'native-deferLoading': [], gateway: [] },
  },
});

let cached = null;
let cachedPath = null;

function clone(x) {
  return JSON.parse(JSON.stringify(x));
}

function sanitizeManagedCustom(rawCustom) {
  const out = {};
  if (!rawCustom || typeof rawCustom !== 'object' || Array.isArray(rawCustom)) return out;
  for (const [key, entry] of Object.entries(rawCustom)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const plugin = String(entry.plugin || key || '').trim();
    if (!plugin || BUILTIN_NAMES.has(plugin) || plugin === 'dsh-plugin-gateway') continue;
    if (plugin.startsWith('@deepseek-ai/') || plugin.startsWith('mcp:') || plugin === 'host-core') continue;
    const checked = validateManageableTools(entry.tools);
    if (!checked.ok) continue;
    out[plugin] = {
      plugin,
      summary: String(entry.summary || 'Owner-confirmed managed plugin').slice(0, 200),
      tools: checked.tools,
      readOnlyTools: Array.isArray(entry.readOnlyTools)
        ? entry.readOnlyTools.filter((t) => checked.tools.includes(t))
        : [],
      writeTools: Array.isArray(entry.writeTools)
        ? entry.writeTools.filter((t) => checked.tools.includes(t))
        : [],
      confirmedAt: typeof entry.confirmedAt === 'string' ? entry.confirmedAt : new Date().toISOString(),
      evidence: String(entry.evidence || 'owner-confirmed').slice(0, 120),
    };
  }
  return out;
}

// 配置校验：坏形状/坏字段一律回退到安全值（read 出错时不会把网关当默认启用，见 loadState）
function sanitize(raw) {
  const base = defaults();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('state root must be a JSON object');
  }
  const out = { ...base, ...raw };
  out.enabled = typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled;
  out.preset = raw.preset && PRESETS[raw.preset] ? raw.preset : base.preset;
  out.managedCustom = sanitizeManagedCustom(raw.managedCustom);

  const plugins = { ...base.plugins };
  if (raw.plugins && typeof raw.plugins === 'object' && !Array.isArray(raw.plugins)) {
    for (const [k, v] of Object.entries(raw.plugins)) {
      if (MODES.includes(v)) plugins[k] = v;
    }
  }
  out.plugins = plugins;

  const t = raw.telemetry && typeof raw.telemetry === 'object' ? raw.telemetry : {};
  out.telemetry = {
    ...base.telemetry,
    ...t,
    call: { ...base.telemetry.call, ...(t.call || {}) },
    baselines: { ...base.telemetry.baselines, ...(t.baselines || {}) },
  };
  for (const k of ['assembles', 'savedSchemaBytes', 'savedEstTokens', 'inspect']) {
    if (typeof out.telemetry[k] !== 'number' || !Number.isFinite(out.telemetry[k])) {
      out.telemetry[k] = base.telemetry[k];
    }
  }
  if (typeof out.configVersion !== 'number' || !Number.isFinite(out.configVersion)) {
    out.configVersion = base.configVersion;
  }
  return out;
}

export function loadState() {
  const curPath = statePath();
  if (cached && cachedPath === curPath) return cached;
  cachedPath = curPath;
  try {
    const raw = JSON.parse(fs.readFileSync(curPath, 'utf8'));
    cached = sanitize(raw);
  } catch (err) {
    const base = defaults();
    if (err && err.code === 'ENOENT') {
      cached = base;
    } else {
      // 坏文件/解析失败：不自动启用网关，并把原因留给面板显示
      base.enabled = false;
      base.loadError = String(err?.message || err);
      cached = base;
    }
  }
  setCustomManifests(cached.managedCustom);
  return cached;
}

export function saveState(state = loadState()) {
  if (state && typeof state === 'object') delete state.loadError;
  cached = state;
  setCustomManifests(state?.managedCustom || {});
  const file = statePath();
  cachedPath = file;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, file);
  return state;
}

export function getState() {
  const s = clone(loadState());
  const last = s.telemetry.lastAssemble || null;
  const byPlugin = (last && last.byPlugin) || {};
  const pluginRows = listManifests().map((m) => {
    const row = byPlugin[m.plugin] || null;
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const registered = row ? num(row.registered) : null;
    const unknownRegistered = row ? num(row.unknownReadOnly ?? row.unknownRegistered) : null;
    return {
      plugin: m.plugin,
      summary: m.summary,
      source: m.source || 'builtin:v1',
      customManaged: Boolean(s.managedCustom && s.managedCustom[m.plugin]),
      mode: s.plugins[m.plugin] || m.mode || 'off',
      declaredCount: m.tools.length,
      declaredReadOnly: m.readOnlyTools.length,
      declaredWrite:
        m.source === 'builtin:v1'
          ? m.tools.length - m.readOnlyTools.length
          : Array.isArray(m.writeTools)
            ? m.writeTools.length
            : 0,
      registeredCount: registered,
      visibleCount: row ? num(row.visible) : null,
      removedCount: row ? num(row.removed) : null,
      readOnlyRegistered: row ? num(row.readOnlyRegistered) : null,
      writeRegistered: row ? num(row.writeRegistered) : null,
      unknownRegistered,
      unknownReadOnly: unknownRegistered,
      schemaBytes: row ? num(row.schemaBytes) : null,
      loadState: registered === null ? 'unobserved' : registered > 0 ? 'loaded' : 'not-loaded',
      // 旧字段保留成「清单声明」口径，避免外部脚本读到 undefined
      toolCount: m.tools.length,
      readOnlyCount: m.readOnlyTools.length,
      writeCount: m.tools.length - m.readOnlyTools.length,
    };
  });
  return { ...s, version: version(), pluginRows };
}

export function updateConfig(patch = {}) {
  const s = loadState();
  if ('enabled' in patch) s.enabled = !!patch.enabled;
  if (patch.preset && PRESETS[patch.preset]) {
    s.preset = patch.preset;
    s.plugins = { ...s.plugins, ...PRESETS[patch.preset] };
  }
  if (patch.plugins && typeof patch.plugins === 'object') {
    for (const [k, v] of Object.entries(patch.plugins)) {
      if (MODES.includes(v)) s.plugins[k] = v;
    }
  }
  s.configVersion = (s.configVersion || 0) + 1;
  return saveState(s);
}

/**
 * Explicit owner opt-in to manage a discovered plugin with confirmed tools.
 * Never allows core, gateway self, schedule_*, or mcp__* tools.
 */
export function managePlugin(spec = {}) {
  const plugin = String(spec?.plugin || '').trim();
  if (!plugin) throw new TypeError('plugin name required');
  if (plugin === 'dsh-plugin-gateway') {
    throw new TypeError('dsh-plugin-gateway cannot manage itself');
  }
  if (plugin.startsWith('@deepseek-ai/') || plugin.startsWith('mcp:') || plugin === 'host-core') {
    throw new TypeError(`protected/core/MCP namespace cannot be managed: ${plugin}`);
  }
  if (BUILTIN_NAMES.has(plugin)) {
    const mode = MODES.includes(spec.mode) ? spec.mode : 'on-demand';
    return updateConfig({ plugins: { [plugin]: mode } });
  }
  const checked = validateManageableTools(spec.tools);
  if (!checked.ok) throw new TypeError(checked.error);
  const mode = MODES.includes(spec.mode) ? spec.mode : 'on-demand';

  const s = loadState();
  s.managedCustom ||= {};
  s.managedCustom[plugin] = {
    plugin,
    summary: String(spec.summary || 'Owner-confirmed managed plugin').slice(0, 200),
    tools: checked.tools,
    readOnlyTools: Array.isArray(spec.readOnlyTools)
      ? spec.readOnlyTools.filter((t) => checked.tools.includes(t))
      : [],
    writeTools: Array.isArray(spec.writeTools)
      ? spec.writeTools.filter((t) => checked.tools.includes(t))
      : [],
    confirmedAt: new Date().toISOString(),
    evidence: String(spec.evidence || 'owner-confirmed').slice(0, 120),
  };
  s.plugins[plugin] = mode;
  s.configVersion = (s.configVersion || 0) + 1;
  return saveState(s);
}

export function unmanagePlugin(pluginName) {
  const plugin = String(pluginName || '').trim();
  if (!plugin) throw new TypeError('plugin name required');
  if (BUILTIN_NAMES.has(plugin)) {
    throw new TypeError(`builtin manifest "${plugin}" cannot be unmanaged; set mode to "always" instead`);
  }
  const s = loadState();
  if (!s.managedCustom || !s.managedCustom[plugin]) {
    throw new Error(`custom managed plugin not found: ${plugin}`);
  }
  delete s.managedCustom[plugin];
  delete s.plugins[plugin];
  s.configVersion = (s.configVersion || 0) + 1;
  return saveState(s);
}

export function modeFor(plugin) {
  const s = loadState();
  if (s.plugins && plugin in s.plugins) return s.plugins[plugin];
  return listManifests().find((x) => x.plugin === plugin)?.mode || 'off';
}

export function recordAssemble({
  originalCount,
  filteredCount,
  beforeBytes,
  afterBytes,
  savedBytes,
  savedEstTokens,
  scope,
  configVersion,
  byPlugin,
  topTools,
  toolInventory,
  at,
}) {
  const s = loadState();
  s.telemetry.assembles += 1;
  s.telemetry.savedSchemaBytes += Math.max(0, savedBytes);
  s.telemetry.savedEstTokens += Math.max(0, savedEstTokens);
  s.telemetry.lastAssemble = {
    originalCount,
    filteredCount,
    removedCount: Math.max(0, originalCount - filteredCount),
    beforeBytes,
    afterBytes,
    savedBytes: Math.max(0, savedBytes),
    savedEstTokens: Math.max(0, savedEstTokens),
    scope: scope ?? null,
    configVersion: configVersion ?? s.configVersion,
    phase: 'pre-filter',
    byPlugin: byPlugin || {},
    topTools: Array.isArray(topTools) ? topTools : [],
    toolInventory: Array.isArray(toolInventory) ? toolInventory : [],
    at: at || new Date().toISOString(),
  };
  saveState(s);
}

export function recordInspect() {
  const s = loadState();
  s.telemetry.inspect += 1;
  saveState(s);
}

export function recordCall(kind) {
  const s = loadState();
  if (kind === 'ok') s.telemetry.call.ok += 1;
  else if (kind === 'versionMismatch') s.telemetry.call.versionMismatch += 1;
  else if (kind === 'invalidArgs') s.telemetry.call.invalidArgs += 1;
  else s.telemetry.call.rejected += 1;
  saveState(s);
}

export function recordBaseline(mode, obs = {}) {
  const s = loadState();
  const key = ['raw', 'native-deferLoading', 'gateway'].includes(mode) ? mode : 'raw';
  const row = {
    at: new Date().toISOString(),
    toolsCount: Number.isFinite(obs.toolsCount) ? obs.toolsCount : 0,
    toolsEstTokens: Number.isFinite(obs.toolsEstTokens) ? obs.toolsEstTokens : 0,
    cacheReadTokens: typeof obs.cacheReadTokens === 'number' ? obs.cacheReadTokens : 'unmeasured',
    cacheWriteTokens: typeof obs.cacheWriteTokens === 'number' ? obs.cacheWriteTokens : 'unmeasured',
  };
  if (!Array.isArray(s.telemetry.baselines[key])) s.telemetry.baselines[key] = [];
  s.telemetry.baselines[key].push(row);
  if (s.telemetry.baselines[key].length > 100) s.telemetry.baselines[key].shift();
  saveState(s);
}

export function baseline() {
  return clone(loadState().telemetry.baselines);
}
