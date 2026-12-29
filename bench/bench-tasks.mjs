#!/usr/bin/env node

/**
 * Task-level acceptance bench for dsh-plugin-gateway.
 *
 * This intentionally uses deterministic local tool stubs. It tests the host
 * gateway contract (discovery, live schemaVersion, argument validation and
 * execution) without sending a test message or calling a remote model.
 * Provider usage is never invented: pass --usage-file <json> to add measured
 * input/cache/output usage (and optional rounds arrays). The optional
 * native-deferLoading bucket is reported as unmeasured when absent. `rounds`
 * in this local bench are observed protocol calls, not claimed model turns.
 */

import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));

const arg = (name, fallback = undefined) => {
  const hit = process.argv.find((item) => item.startsWith(`--${name}=`));
  return hit === undefined ? fallback : hit.slice(name.length + 3);
};
const numberArg = (name, fallback) => {
  const n = Number(arg(name, fallback));
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
};

const defaultGatewayRoot = fs.existsSync(path.join(scriptDir, 'index.js'))
  ? scriptDir
  : path.resolve(scriptDir, '..');
const gatewayRoot = path.resolve(arg('repo', process.env.DSH_PLUGIN_GATEWAY_ROOT || defaultGatewayRoot));
const gatewayModule = pathToFileURL(path.join(gatewayRoot, 'index.js')).href;
const schemaModule = pathToFileURL(path.join(gatewayRoot, 'lib', 'schema.js')).href;
const { computeSchemaVersion, canonicalJson } = await import(schemaModule);

const samples = numberArg('samples', 5);
const roundBudget = numberArg('round-budget', 3);
const usageFile = arg('usage', null) || arg('usage-file', null);
const stateFile = arg('state', path.join(os.tmpdir(), `dsh-plugin-gateway-bench-${process.pid}.json`));
const productionStateFile = arg('prod-state', process.env.DSH_PLUGIN_GATEWAY_PROD_STATE || null);
const assertMode = process.argv.includes('--assert');

const taskFixtures = [
  {
    id: 'workflow_lite',
    plugin: '@xiaoso/dsh-workflow-lite',
    actionId: 'workflow_lite',
    summary: 'Create or resume one workflow instance.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['resume', 'state', 'inspect'] },
        instance: { type: 'string', minLength: 1 },
      },
      required: ['action'],
      additionalProperties: false,
    },
    arguments: { action: 'resume', instance: 'bench-instance' },
    marker: 'workflow_lite:ok',
  },
  {
    id: 'agent_teams',
    plugin: '@nanmicoder/dsh-agent-teams',
    actionId: 'agent_teams_status',
    summary: 'Read the current team status.',
    parameters: {
      type: 'object',
      properties: { teamId: { type: 'string', minLength: 1 } },
      required: [],
      additionalProperties: false,
    },
    arguments: { teamId: 'bench-team' },
    marker: 'agent_teams_status:ok',
  },
  {
    id: 'prime_memory',
    plugin: 'dsh-prime-memory',
    actionId: 'memory_read_scene',
    summary: 'Read one memory scene.',
    parameters: {
      type: 'object',
      properties: { scene: { type: 'string', minLength: 1 } },
      required: ['scene'],
      additionalProperties: false,
    },
    arguments: { scene: 'bench-scene' },
    marker: 'memory_read_scene:ok',
  },
  {
    id: 'prime_memory_discovery',
    plugin: 'dsh-prime-memory',
    actionId: 'memory_read_scene',
    summary: 'Discover the memory plugin and read one scene.',
    parameters: {
      type: 'object',
      properties: { scene: { type: 'string', minLength: 1 } },
      required: ['scene'],
      additionalProperties: false,
    },
    arguments: { scene: 'bench-discovered-scene' },
    marker: 'memory_read_scene:ok',
    discovery: true,
  },
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

const toolNameOf = (value) => (typeof value === 'string' ? value : value?.name || value?.toolName || '');

function bytes(value) {
  return Buffer.byteLength(JSON.stringify(value));
}

function hashConfig(value) {
  if (!value || typeof value !== 'object') return null;
  const config = {
    enabled: value.enabled,
    preset: value.preset,
    plugins: value.plugins,
    managedCustom: value.managedCustom,
    configVersion: value.configVersion,
  };
  return crypto.createHash('sha256').update(canonicalJson(config)).digest('hex').slice(0, 16);
}

function readConfigHash(file) {
  if (!file) return null;
  try {
    return hashConfig(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return null;
  }
}

function readPackageVersion(root) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

function readProductionSnapshot(file) {
  if (!file) return { status: 'not-configured', path: null, configHash: null, lastAssemble: null };
  try {
    const production = JSON.parse(fs.readFileSync(file, 'utf8'));
    const last = production?.telemetry?.lastAssemble;
    return {
      status: 'measured',
      path: file,
      configHash: hashConfig(production),
      lastAssemble: last ? {
        beforeBytes: last.beforeBytes ?? null,
        afterBytes: last.afterBytes ?? null,
        savedBytes: last.savedBytes ?? null,
        savedEstTokens: last.savedEstTokens ?? null,
        configVersion: last.configVersion ?? null,
      } : null,
    };
  } catch (error) {
    return { status: 'unavailable', path: file, configHash: null, lastAssemble: null, error: String(error?.message || error) };
  }
}

function promptTool(def) {
  if (!def || typeof def !== 'object') return def;
  const out = {};
  for (const [key, value] of Object.entries(def)) {
    if (key !== 'execute' && typeof value !== 'function') out[key] = clone(value);
  }
  return out;
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * p;
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  if (lo === hi) return sorted[lo];
  return Number((sorted[lo] + (sorted[hi] - sorted[lo]) * (index - lo)).toFixed(2));
}

function makeState() {
  const managedCustom = {
    '@xiaoso/dsh-workflow-lite': {
      plugin: '@xiaoso/dsh-workflow-lite',
      summary: 'workflow-lite bench fixture',
      tools: ['workflow_lite'],
      readOnlyTools: [],
      writeTools: [],
      confirmedAt: new Date().toISOString(),
      evidence: 'bench-fixture',
    },
    '@nanmicoder/dsh-agent-teams': {
      plugin: '@nanmicoder/dsh-agent-teams',
      summary: 'agent-teams bench fixture',
      tools: ['agent_teams_status'],
      readOnlyTools: ['agent_teams_status'],
      writeTools: [],
      confirmedAt: new Date().toISOString(),
      evidence: 'bench-fixture',
    },
  };
  return {
    enabled: true,
    preset: 'pilot-safe',
    plugins: {
      'dsh-prime-memory': 'on-demand',
      '@xiaoso/dsh-workflow-lite': 'on-demand',
      '@nanmicoder/dsh-agent-teams': 'on-demand',
    },
    managedCustom,
    configVersion: 1,
  };
}

function hostContext() {
  const defs = new Map();
  const handlers = new Map();
  const executions = [];
  const protocolCalls = [];
  const ctx = {
    tools: {
      register(def) { defs.set(def.name, def); },
      get(name) { return defs.get(name); },
      async execute(req) {
        const def = defs.get(req.name);
        if (!def) throw new Error(`missing tool: ${req.name}`);
        executions.push({ name: req.name, arguments: clone(req.arguments ?? {}) });
        return def.execute(req.arguments ?? {}, req);
      },
    },
    on(event, fn) { handlers.set(event, fn); },
    logger: { info() {}, warn() {} },
  };
  return { ctx, defs, handlers, executions, protocolCalls };
}

function registerFixtures(host) {
  for (const task of taskFixtures) {
    host.defs.set(task.actionId, {
      name: task.actionId,
      description: `${task.summary} (${task.id})`,
      parameters: task.parameters,
      async execute(args) {
        if (task.id === 'workflow_lite' && args.action !== 'resume') {
          return { marker: task.marker, action: args.action };
        }
        return { marker: task.marker, arguments: clone(args) };
      },
    });
  }
}

function taskMap() {
  return new Map(taskFixtures.map((task) => [task.id, task]));
}

function runMeter(kind) {
  const calls = [];
  return {
    kind,
    calls,
    record(type, details = {}) { calls.push({ type, ...details }); },
    rounds() { return calls.length; },
  };
}

async function runRaw(task, host) {
  const meter = runMeter('raw');
  meter.record('tool', { name: task.actionId });
  host.protocolCalls.push({ mode: 'raw', task: task.id, calls: meter.calls });
  const def = host.defs.get(task.actionId);
  if (!def) return { ok: false, failure: 'toolNotFound', rounds: meter.rounds(), toolCalls: meter.calls.length, roundsKind: 'protocol' };
  try {
    const result = await def.execute(clone(task.arguments), { agent: 'bench', callId: `raw:${task.id}` });
    return {
      ok: result?.marker === task.marker,
      failure: result?.marker === task.marker ? null : 'executionFailed',
      rounds: meter.rounds(),
      toolCalls: meter.calls.length,
      roundsKind: 'protocol',
      result,
    };
  } catch (error) {
    return { ok: false, failure: 'executionFailed', rounds: meter.rounds(), toolCalls: meter.calls.length, roundsKind: 'protocol', error: String(error?.message || error) };
  }
}

async function runGateway(task, gatewayDefs, host, mode = 'normal') {
  const meter = runMeter('gateway');
  const inspect = gatewayDefs.get('plugin_inspect');
  const call = gatewayDefs.get('plugin_call');
  if (!inspect || !call) return { ok: false, failure: 'gatewayUnavailable', rounds: meter.rounds(), toolCalls: meter.calls.length, roundsKind: 'protocol' };

  let inspected;
  if (task.discovery) {
    meter.record('plugin_inspect', { scope: 'catalog' });
    inspected = await inspect.execute({}, { agent: 'bench' });
    const catalogEntry = inspected?.plugins?.find((entry) => entry.plugin === task.plugin);
    if (!catalogEntry) {
      host.protocolCalls.push({ mode: 'gateway', task: task.id, calls: meter.calls });
      return { ok: false, failure: 'pluginNotFoundInCatalog', rounds: meter.rounds(), toolCalls: meter.calls.length, roundsKind: 'protocol', inspect: inspected };
    }
  }
  meter.record('plugin_inspect', { scope: 'plugin', plugin: task.plugin });
  inspected = await inspect.execute({ plugin: task.plugin }, { agent: 'bench' });
  const action = inspected?.actions?.find((entry) => entry.actionId === task.actionId);
  if (!action) {
    host.protocolCalls.push({ mode: 'gateway', task: task.id, calls: meter.calls });
    return { ok: false, failure: 'toolNotFound', rounds: meter.rounds(), toolCalls: meter.calls.length, roundsKind: 'protocol', inspect: inspected };
  }

  const args = mode === 'schema-mismatch'
    ? { ...clone(task.arguments), __schemaVersion: 'stale' }
    : clone(task.arguments);
  meter.record('plugin_call', { plugin: task.plugin, actionId: task.actionId });
  const callOut = await call.execute({
    plugin: task.plugin,
    actionId: task.actionId,
    schemaVersion: mode === 'schema-mismatch' ? 'stale' : action.schemaVersion,
    arguments: args,
  }, { agent: 'bench', callId: `gateway:${task.id}` });

  if (mode === 'schema-mismatch') {
    host.protocolCalls.push({ mode: 'gateway', task: task.id, calls: meter.calls });
    return {
      ok: callOut?.error !== 'SCHEMA_VERSION_MISMATCH',
      failure: callOut?.error === 'SCHEMA_VERSION_MISMATCH' ? null : 'schemaMismatchRegression',
      rounds: meter.rounds(),
      toolCalls: meter.calls.length,
      roundsKind: 'protocol',
      inspect: inspected,
      result: callOut,
    };
  }
  if (callOut?.error === 'INVALID_ARGUMENTS') {
    host.protocolCalls.push({ mode: 'gateway', task: task.id, calls: meter.calls });
    return { ok: false, failure: 'invalidArgs', rounds: meter.rounds(), toolCalls: meter.calls.length, roundsKind: 'protocol', inspect: inspected, result: callOut };
  }
  if (callOut?.error) {
    host.protocolCalls.push({ mode: 'gateway', task: task.id, calls: meter.calls });
    return { ok: false, failure: callOut.error, rounds: meter.rounds(), toolCalls: meter.calls.length, roundsKind: 'protocol', inspect: inspected, result: callOut };
  }
  const marker = callOut?.result?.marker;
  host.protocolCalls.push({ mode: 'gateway', task: task.id, calls: meter.calls });
  return {
    ok: marker === task.marker,
    failure: marker === task.marker ? null : 'executionFailed',
    rounds: meter.rounds(),
    toolCalls: meter.calls.length,
    roundsKind: 'protocol',
    inspect: inspected,
    result: callOut,
  };
}

function summarizeRuns(runs) {
  const counts = {};
  for (const run of runs) if (run.failure) counts[run.failure] = (counts[run.failure] || 0) + 1;
  return {
    samples: runs.length,
    successes: runs.filter((run) => run.ok).length,
    successRate: runs.length ? Number((runs.filter((run) => run.ok).length / runs.length).toFixed(4)) : 0,
    failures: runs.length - runs.filter((run) => run.ok).length,
    failureKinds: counts,
    roundsKind: 'protocol',
    rounds: {
      p50: percentile(runs.map((run) => run.rounds), 0.5),
      p95: percentile(runs.map((run) => run.rounds), 0.95),
      values: runs.map((run) => run.rounds),
    },
    toolCalls: runs.reduce((sum, run) => sum + (run.toolCalls || 0), 0),
  };
}

function readUsage() {
  const empty = {
    status: 'unmeasured',
    source: null,
    raw: null,
    'native-deferLoading': { status: 'unmeasured' },
    gateway: null,
    measuredPair: false,
  };
  if (!usageFile) return empty;
  try {
    const data = JSON.parse(fs.readFileSync(usageFile, 'utf8'));
    const normalize = (value) => {
      if (!value || typeof value !== 'object') return null;
      const keys = ['input', 'cache', 'output'];
      if (!keys.every((key) => Number.isFinite(Number(value[key])))) return null;
      const out = Object.fromEntries(keys.map((key) => [key, Number(value[key])]));
      if (Array.isArray(value.rounds) && value.rounds.every((n) => Number.isFinite(Number(n)))) {
        out.rounds = value.rounds.map(Number);
      }
      return out;
    };
    const raw = normalize(data.raw);
    const native = normalize(data['native-deferLoading'] || data.nativeDeferLoading);
    const gateway = normalize(data.gateway);
    const measuredPair = Boolean(raw && gateway);
    if (!measuredPair) {
      return {
        status: 'invalid',
        source: usageFile,
        raw,
        'native-deferLoading': native || { status: 'unmeasured' },
        gateway,
        measuredPair: false,
      };
    }
    return {
      status: native ? 'measured' : 'measured-partial',
      source: usageFile,
      raw,
      'native-deferLoading': native || { status: 'unmeasured' },
      gateway,
      measuredPair: true,
    };
  } catch (error) {
    return {
      status: 'invalid',
      source: usageFile,
      error: String(error?.message || error),
      raw: null,
      'native-deferLoading': { status: 'unmeasured' },
      gateway: null,
      measuredPair: false,
    };
  }
}

function usageReport(usage, visibility, metadata = {}) {
  if (!usage.measuredPair) {
    return {
      gatewayVersion: metadata.gatewayVersion || null,
      configHash: metadata.configHash || null,
      status: usage.status,
      measuredPair: false,
      raw: usage.raw,
      'native-deferLoading': usage['native-deferLoading'],
      gateway: usage.gateway,
      estimatedPromptTokensSaved: visibility.estimatedPromptTokensSaved,
      extraTokenCost: null,
      netSavings: null,
      note: '供应商 input/cache/output usage 未提供；不把估算值当实测。',
    };
  }
  const rawBillable = usage.raw.input + usage.raw.output;
  const gatewayBillable = usage.gateway.input + usage.gateway.output;
  const extraTokenCost = gatewayBillable - rawBillable;
  const netSavings = rawBillable - gatewayBillable;
  return {
    gatewayVersion: metadata.gatewayVersion || null,
    configHash: metadata.configHash || null,
    status: usage.status,
    measuredPair: true,
    raw: usage.raw,
    'native-deferLoading': usage['native-deferLoading'],
    gateway: usage.gateway,
    measuredRounds: usage.raw?.rounds && usage.gateway?.rounds
      ? {
          raw: { p50: percentile(usage.raw.rounds, 0.5), p95: percentile(usage.raw.rounds, 0.95) },
          gateway: { p50: percentile(usage.gateway.rounds, 0.5), p95: percentile(usage.gateway.rounds, 0.95) },
        }
      : null,
    estimatedPromptTokensSaved: visibility.estimatedPromptTokensSaved,
    extraTokenCost,
    netSavings,
    netSavingsPositive: netSavings > 0,
    note: 'netSavings 是 raw 与 gateway 的实测 billable(input + output) 差值；estimatedPromptTokensSaved 是独立的 schema 字节估算，cache 单独报告。',
  };
}

async function main() {
  const taskIndex = taskMap();
  const host = hostContext();
  registerFixtures(host);

  const originalState = fs.existsSync(stateFile) ? fs.readFileSync(stateFile) : null;
  fs.writeFileSync(stateFile, JSON.stringify(makeState(), null, 2), 'utf8');
  const previousStateEnv = process.env.DSH_PLUGIN_GATEWAY_STATE;
  process.env.DSH_PLUGIN_GATEWAY_STATE = stateFile;
  const metadata = {
    gatewayVersion: readPackageVersion(gatewayRoot),
    configHash: readConfigHash(stateFile),
    statePath: stateFile,
    production: readProductionSnapshot(productionStateFile),
  };

  let gatewayApi;
  try {
    const gateway = await import(gatewayModule);
    gatewayApi = gateway.apply(host.ctx);
    const gatewayDefs = host.defs;
      const gatewayTools = ['plugin_inspect', 'plugin_call']
        .map((name) => promptTool(gatewayDefs.get(name)))
        .filter(Boolean);
    const rawRuns = [];
    const gatewayRuns = [];
    const byTask = {};

    for (const task of taskFixtures) {
      const raw = [];
      const gated = [];
      for (let i = 0; i < samples; i += 1) {
        raw.push(await runRaw(task, host));
        gated.push(await runGateway(task, gatewayDefs, host));
      }
      rawRuns.push(...raw);
      gatewayRuns.push(...gated);
      byTask[task.id] = {
        plugin: task.plugin,
        actionId: task.actionId,
        raw: summarizeRuns(raw),
        gateway: summarizeRuns(gated),
        gatewayRoundDelta: summarizeRuns(gated).rounds.p95 - summarizeRuns(raw).rounds.p95,
        recommendAlways: gated.some((run) => !run.ok),
      };
    }

    const rawSummary = summarizeRuns(rawRuns);
    const gatewaySummary = summarizeRuns(gatewayRuns);
    const rawTools = taskFixtures.map((task) => ({ name: task.actionId, description: task.summary, parameters: task.parameters }));
    const visibleRawBytes = bytes(rawTools);
    const visibleGatewayBytes = bytes(gatewayTools);
    const visibility = {
      rawBytes: visibleRawBytes,
      gatewayBytes: visibleGatewayBytes,
      savedBytes: visibleRawBytes - visibleGatewayBytes,
      estimatedPromptTokensSaved: Math.floor((visibleRawBytes - visibleGatewayBytes) / 4),
      note: '任务夹具的可见 schema 估算；生产全量节省请看 visibility.productionSnapshot。',
      gatewayTools,
      productionSnapshot: metadata.production.lastAssemble,
    };

    const probeTask = taskIndex.get('prime_memory');
    const probeInspect = await gatewayDefs.get('plugin_inspect').execute({ plugin: probeTask.plugin }, { agent: 'bench' });
    const probeAction = probeInspect.actions?.find((entry) => entry.actionId === probeTask.actionId);
    const regression = {
      schemaVersion: probeAction?.schemaVersion === computeSchemaVersion(probeTask.parameters),
      schemaMismatchZeroSideEffect: false,
      invalidArgsZeroSideEffect: false,
      modeSwitch: false,
      statusExplanation: false,
    };
    const beforeExecutions = host.executions.length;
    const mismatch = await gatewayDefs.get('plugin_call').execute({
      plugin: probeTask.plugin,
      actionId: probeTask.actionId,
      schemaVersion: 'stale',
      arguments: probeTask.arguments,
    }, { agent: 'bench', callId: 'probe-mismatch' });
    regression.schemaMismatchZeroSideEffect = mismatch?.error === 'SCHEMA_VERSION_MISMATCH' && host.executions.length === beforeExecutions;
    const invalid = await gatewayDefs.get('plugin_call').execute({
      plugin: probeTask.plugin,
      actionId: probeTask.actionId,
      schemaVersion: probeAction?.schemaVersion,
      arguments: {},
    }, { agent: 'bench', callId: 'probe-invalid' });
    regression.invalidArgsZeroSideEffect = invalid?.error === 'INVALID_ARGUMENTS' && host.executions.length === beforeExecutions;
    const assembleHandler = host.handlers.get('system-prompt/assemble');
    let statusExplanationDetails = { invoked: false, removed: [], inventory: {}, loadStates: {} };
    if (typeof assembleHandler === 'function') {
      const assembledInput = {
        tools: [
          promptTool(host.defs.get('workflow_lite')),
          promptTool(host.defs.get('memory_read_scene')),
          promptTool(gatewayDefs.get('plugin_inspect')),
          promptTool(gatewayDefs.get('plugin_call')),
          { name: 'pwsh', description: 'protected host tool', parameters: { type: 'object' } },
          { name: 'unmanaged_bench_tool', description: 'unmanaged fixture tool', parameters: { type: 'object' } },
        ],
      };
      const assembled = await assembleHandler(
        assembledInput,
        { agent: { sessionId: 'bench-status' } },
        async () => assembledInput
      );
      const names = (assembled?.tools || []).map((tool) => toolNameOf(tool));
      const inventory = gatewayApi.getDiscovery().toolInventory || [];
      const byName = Object.fromEntries(inventory.map((row) => [row.name, row]));
      const pluginRows = gatewayApi.getState().pluginRows || [];
      statusExplanationDetails = {
        invoked: true,
        removed: assembledInput.tools.map((tool) => toolNameOf(tool)).filter((name) => !names.includes(name)),
        inventory: {
          workflow_lite: byName.workflow_lite?.evidence || null,
          plugin_inspect: byName.plugin_inspect?.evidence || null,
          unmanaged_bench_tool: byName.unmanaged_bench_tool?.evidence || null,
          pwsh: byName.pwsh?.evidence || null,
        },
        loadStates: Object.fromEntries(pluginRows.map((row) => [row.plugin, row.loadState])),
      };
      regression.statusExplanation =
        statusExplanationDetails.invoked
        && statusExplanationDetails.removed.includes('workflow_lite')
        && statusExplanationDetails.removed.includes('memory_read_scene')
        && names.includes('plugin_inspect')
        && names.includes('plugin_call')
        && statusExplanationDetails.inventory.workflow_lite === 'manifest-verified'
        && statusExplanationDetails.inventory.plugin_inspect === 'gateway-self'
        && statusExplanationDetails.inventory.unmanaged_bench_tool === 'none'
        && statusExplanationDetails.inventory.pwsh === 'protected-core-whitelist';
    }
    const beforeMode = gatewayApi.getState().plugins?.['@xiaoso/dsh-workflow-lite'];
    gatewayApi.updateConfig({ plugins: { '@xiaoso/dsh-workflow-lite': 'always' } });
    const afterMode = gatewayApi.getState().plugins?.['@xiaoso/dsh-workflow-lite'];
    regression.modeSwitch = beforeMode === 'on-demand' && afterMode === 'always';

    const usage = readUsage();
    const tokenReport = usageReport(usage, visibility, metadata);
    const recommendation = Object.values(byTask)
      .filter((row) => row.recommendAlways)
      .map((row) => ({ plugin: row.plugin, actionId: row.actionId, reason: 'gateway task failed' }));
    const result = {
      ok: gatewaySummary.successRate >= rawSummary.successRate
        && gatewaySummary.failures <= rawSummary.failures
        && gatewaySummary.rounds.p95 <= roundBudget
        && Object.values(regression).every(Boolean)
        && (!tokenReport.measuredPair || tokenReport.netSavingsPositive),
      fixture: {
        samples,
        roundBudget,
        gatewayVersion: metadata.gatewayVersion,
        configHash: metadata.configHash,
        tasks: taskFixtures.map((task) => ({ id: task.id, plugin: task.plugin, actionId: task.actionId })),
      },
      runs: { raw: rawSummary, gateway: gatewaySummary, byTask },
      visibility,
      usage: tokenReport,
      regression,
      regressionDetails: { statusExplanation: statusExplanationDetails },
      recommendation: { restoreAlways: recommendation },
      gate: {
        successRateNotLower: gatewaySummary.successRate >= rawSummary.successRate,
        noAdditionalFailures: gatewaySummary.failures <= rawSummary.failures,
        p95WithinBudget: gatewaySummary.rounds.p95 <= roundBudget,
        netSavings: tokenReport.measuredPair ? tokenReport.netSavingsPositive : 'unmeasured',
      },
      metadata,
    };
    console.log(JSON.stringify(result, null, 2));
    if (assertMode && (!result.ok || !usage.measuredPair)) process.exitCode = 1;
  } finally {
    if (previousStateEnv === undefined) delete process.env.DSH_PLUGIN_GATEWAY_STATE;
    else process.env.DSH_PLUGIN_GATEWAY_STATE = previousStateEnv;
    if (originalState === null) fs.rmSync(stateFile, { force: true });
    else fs.writeFileSync(stateFile, originalState);
  }
}

await main();

