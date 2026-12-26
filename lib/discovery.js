import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isProtectedTool } from './registry.js';

export const PUBLIC_OWNER_API_STATUS = 'unverified-no-public-api';

const GATEWAY_PLUGIN = 'dsh-plugin-gateway';

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const scalar = (v) => (typeof v === 'number' ? v : text(v) || null);

function estimateBytes(v) {
  try {
    return Buffer.byteLength(JSON.stringify(v ?? {}));
  } catch {
    return 0;
  }
}

function readJsonSync(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

function resolveLocalPackageVersion(spec, profileDir) {
  const s = text(spec);
  if (!s) return null;
  if (/^(link:|file:)/i.test(s)) {
    const rawTarget = s.replace(/^(link:|file:)/i, '');
    const resolved = path.isAbsolute(rawTarget) ? rawTarget : path.resolve(profileDir, rawTarget);
    const pkg = readJsonSync(path.join(resolved, 'package.json'));
    if (pkg && text(pkg.version)) return text(pkg.version);
    return null;
  }
  const nmPkg = readJsonSync(path.join(profileDir, 'node_modules', s, 'package.json'));
  return nmPkg && text(nmPkg.version) ? text(nmPkg.version) : null;
}

export function scanRunningFibers(ctx) {
  const items = [];
  const registry = ctx?.registry;
  if (!registry) {
    return { status: 'unavailable', reason: 'ctx.registry unavailable', items };
  }
  try {
    const values = typeof registry.values === 'function' ? registry.values() : registry;
    if (typeof values?.[Symbol.iterator] !== 'function') {
      return { status: 'unavailable', reason: 'ctx.registry is not iterable', items };
    }
    for (const entry of values) {
      const fiber = Array.isArray(entry) ? entry[1] : entry;
      if (!fiber) continue;
      try {
        const plugin = fiber.plugin ?? fiber.runtime?.plugin;
        const name =
          text(fiber.name) ||
          text(plugin?.name) ||
          text(plugin) ||
          text(fiber.runtime?.name) ||
          text(fiber) ||
          'unknown';
        items.push({
          name,
          id: scalar(fiber.uid ?? fiber.id ?? fiber.runtime?.id),
          state: scalar(fiber.state ?? fiber.phase ?? fiber.runtime?.phase) ?? 'unknown',
          source: 'cordis-registry',
        });
      } catch {
        /* Skip disposed fiber */
      }
    }
    return { status: 'ok', reason: null, items };
  } catch (err) {
    return { status: 'unavailable', reason: String(err?.message || err), items };
  }
}

export function scanInstalledPackages({
  profilePackagePath,
  managedPlugins = [],
  managedModes = {},
} = {}) {
  const profileDir = process.env.DSH_PROFILE_DIR || path.join(os.homedir(), '.dsh', 'profiles', 'desktop');
  const sourceFile = profilePackagePath || path.join(profileDir, 'package.json');
  const pkg = readJsonSync(sourceFile);
  if (!pkg || typeof pkg !== 'object') {
    return {
      status: 'unavailable',
      sourceFile,
      reason: 'profile package.json unreadable',
      bundlesCount: 0,
      dependenciesCount: 0,
      items: [],
    };
  }

  const managedSet = new Set(managedPlugins);
  const bundlesRaw = pkg?.dsh?.profile?.bundles;
  const depsRaw = pkg?.dependencies;
  const byName = new Map();

  const ensure = (name) => {
    const clean = text(name);
    if (!clean) return null;
    if (!byName.has(clean)) {
      const isGatewaySelf = clean === GATEWAY_PLUGIN;
      const managed = !isGatewaySelf && managedSet.has(clean);
      byName.set(clean, {
        name: clean,
        spec: null,
        installedVersion: null,
        inBundles: false,
        inDependencies: false,
        isGatewaySelf,
        managed,
        mode: managed ? managedModes[clean] || 'always' : 'unmanaged',
      });
    }
    return byName.get(clean);
  };

  let bundlesCount = 0;
  if (Array.isArray(bundlesRaw)) {
    for (const item of bundlesRaw) {
      const name = Array.isArray(item) ? item[0] : text(item) || item?.name || item?.package;
      const row = ensure(name);
      if (!row) continue;
      if (!row.inBundles) bundlesCount += 1;
      row.inBundles = true;
      const spec = Array.isArray(item) ? item[1] : item?.spec ?? item?.version;
      if (text(spec)) row.spec = text(spec);
    }
  } else if (bundlesRaw && typeof bundlesRaw === 'object') {
    for (const [k, v] of Object.entries(bundlesRaw)) {
      const row = ensure(k);
      if (!row) continue;
      if (!row.inBundles) bundlesCount += 1;
      row.inBundles = true;
      if (text(v)) row.spec = text(v);
    }
  }

  let dependenciesCount = 0;
  if (depsRaw && typeof depsRaw === 'object' && !Array.isArray(depsRaw)) {
    for (const [k, v] of Object.entries(depsRaw)) {
      const row = ensure(k);
      if (!row) continue;
      if (!row.inDependencies) dependenciesCount += 1;
      row.inDependencies = true;
      if (text(v)) row.spec = text(v);
      const localVer = resolveLocalPackageVersion(v, path.dirname(sourceFile));
      if (localVer) {
        row.installedVersion = localVer;
      } else {
        const nmPkg = readJsonSync(path.join(path.dirname(sourceFile), 'node_modules', k, 'package.json'));
        row.installedVersion = (nmPkg && text(nmPkg.version)) || text(v) || null;
      }
    }
  }

  return {
    status: 'ok',
    sourceFile,
    reason: null,
    bundlesCount,
    dependenciesCount,
    items: [...byName.values()],
  };
}

export function classifyReadOnly(item, manifest) {
  const flag = item?.readOnly ?? item?.annotations?.readOnlyHint ?? item?.readOnlyHint;
  if (flag === true || flag === 'read-only') return 'read-only';
  if (flag === false || flag === 'write') return 'write';
  const name = typeof item === 'string' ? item : item?.name || item?.toolName || '';
  if (manifest?.readOnlyTools?.includes(name)) return 'read-only';
  if (manifest?.writeTools?.includes(name)) return 'write';
  return 'unknown';
}

export function analyzeObservedTools(
  tools = [],
  {
    sizes,
    manifests = [],
    runningFibers = [],
    installedPackages = [],
    scope = 'unknown',
    configVersion = null,
    sampledAt = new Date().toISOString(),
  } = {}
) {
  const manifestByTool = new Map();
  for (const m of manifests) {
    for (const t of m.tools || []) {
      if (!manifestByTool.has(t)) manifestByTool.set(t, m);
    }
  }

  // Build non-ambiguous prefix candidates from installed bundles & running fibers (display-only)
  const prefixOwners = new Map();
  const addPrefix = (rawPrefix, ownerName) => {
    const p = text(rawPrefix).toLowerCase();
    if (!p || !ownerName || ownerName === GATEWAY_PLUGIN || ownerName === 'unknown') return;
    if (prefixOwners.has(p) && prefixOwners.get(p) !== ownerName) {
      prefixOwners.set(p, null); // ambiguous
    } else {
      prefixOwners.set(p, ownerName);
    }
  };
  const registerNameHints = (pkgName) => {
    const clean = text(pkgName);
    if (!clean || clean === GATEWAY_PLUGIN) return;
    const base = clean.split('/').pop().replace(/^dsh-/, '').replace(/-/g, '_');
    addPrefix(base, clean);
  };
  for (const p of installedPackages) {
    if (p.inBundles) registerNameHints(p.name);
  }
  for (const f of runningFibers) {
    registerNameHints(f.name);
  }

  return tools.map((item) => {
    const tName = typeof item === 'string' ? item : item?.name || item?.toolName || '';
    const bytes = sizes?.get(item) ?? estimateBytes(item);
    const isProt = isProtectedTool(tName);
    const mcpMatch = /^mcp__(.+?)__.+/.exec(tName);

    if (mcpMatch) {
      return {
        name: tName,
        owner: `mcp:${mcpMatch[1]}`,
        candidateOwner: null,
        evidence: 'mcp-prefix',
        confidence: 'confirmed',
        readOnly: classifyReadOnly(item, null),
        sessionScope: scope,
        sampledAt,
        configVersion,
        phase: 'pre-filter',
        bytes,
        protected: true,
        managed: false,
      };
    }

    if (tName === 'plugin_inspect' || tName === 'plugin_call') {
      return {
        name: tName,
        owner: GATEWAY_PLUGIN,
        candidateOwner: null,
        evidence: 'gateway-self',
        confidence: 'confirmed',
        readOnly: tName === 'plugin_inspect' ? 'read-only' : 'unknown',
        sessionScope: scope,
        sampledAt,
        configVersion,
        phase: 'pre-filter',
        bytes,
        protected: true,
        managed: false,
      };
    }

    if (isProt) {
      return {
        name: tName,
        owner: 'host-core',
        candidateOwner: null,
        evidence: 'protected-core-whitelist',
        confidence: 'confirmed',
        readOnly: classifyReadOnly(item, null),
        sessionScope: scope,
        sampledAt,
        configVersion,
        phase: 'pre-filter',
        bytes,
        protected: true,
        managed: false,
      };
    }

    const m = manifestByTool.get(tName);
    if (m) {
      return {
        name: tName,
        owner: m.plugin,
        candidateOwner: null,
        evidence: 'manifest-verified',
        confidence: 'confirmed',
        readOnly: classifyReadOnly(item, m),
        sessionScope: scope,
        sampledAt,
        configVersion,
        phase: 'pre-filter',
        bytes,
        protected: false,
        managed: true,
      };
    }

    // Prefix heuristic: ALWAYS keep owner = 'unknown' and populate candidateOwner only
    let candidateOwner = null;
    if (tName.includes('_')) {
      const parts = tName.toLowerCase().split('_');
      while (parts.length > 1) {
        parts.pop();
        const pref = parts.join('_');
        if (prefixOwners.has(pref)) {
          const hit = prefixOwners.get(pref);
          if (hit) candidateOwner = hit;
          break;
        }
      }
    }

    return {
      name: tName || '(unnamed)',
      owner: 'unknown',
      candidateOwner,
      evidence: candidateOwner ? 'prefix-candidate' : 'none',
      confidence: candidateOwner ? 'candidate-only' : 'unknown',
      readOnly: classifyReadOnly(item, null),
      sessionScope: scope,
      sampledAt,
      configVersion,
      phase: 'pre-filter',
      bytes,
      protected: false,
      managed: false,
    };
  });
}

export function buildUnmanagedCandidates({
  installedPackages = [],
  runningFibers = [],
  toolInventory = [],
} = {}) {
  const runningNames = new Set(runningFibers.map((f) => f.name));
  const candidates = [];
  for (const pkg of installedPackages) {
    if (!pkg.inBundles || pkg.managed || pkg.isGatewaySelf) continue;
    if (pkg.name.startsWith('@deepseek-ai/')) continue;
    const candidateTools = toolInventory
      .filter((t) => !t.protected && !t.managed && t.candidateOwner === pkg.name)
      .map((t) => t.name);
    candidates.push({
      plugin: pkg.name,
      installedVersion: pkg.installedVersion,
      running: runningNames.has(pkg.name),
      candidateTools,
      notice: 'Newly discovered unmanaged bundle; remains passthrough until owner explicitly opts in.',
    });
  }
  return candidates;
}

function collectMarketFiles(baseDir) {
  const out = [];
  const walk = (dir, depth = 0) => {
    if (depth > 4) return;
    let ents;
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const fp = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(fp, depth + 1);
      } else if (e.isFile() && e.name.endsWith('.json')) {
        out.push(fp);
      }
    }
  };
  walk(baseDir);
  return out;
}

export function readMarketCatalog({
  marketCatalogDir,
  marketCatalogFile,
  q = '',
  limit = 50,
  installedSet = new Set(),
  bundlesSet = new Set(),
} = {}) {
  const refreshedAt = new Date().toISOString();
  const query = text(q).toLowerCase();
  const maxItems = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.min(200, Number(limit)) : 50;
  const dir = marketCatalogDir || process.env.DSH_MARKET_DIR || path.join(os.homedir(), '.dsh', 'dsh-market');
  const files = marketCatalogFile ? [marketCatalogFile] : collectMarketFiles(dir);

  const itemsMap = new Map();
  let sourceFile = null;

  for (const f of files) {
    const json = readJsonSync(f);
    if (!json || typeof json !== 'object') continue;
    const rawList =
      (Array.isArray(json?.data?.plugins) && json.data.plugins) ||
      (Array.isArray(json?.plugins) && json.plugins) ||
      (Array.isArray(json?.items) && json.items) ||
      (Array.isArray(json?.packages) && json.packages) ||
      (Array.isArray(json) && json) ||
      null;
    if (!rawList) continue;
    if (!sourceFile) sourceFile = f;
    for (const row of rawList) {
      if (!row || typeof row !== 'object') continue;
      const pkgName = text(row.npm) || text(row.name);
      if (!pkgName || itemsMap.has(pkgName)) continue;
      const desc =
        typeof row.description === 'string'
          ? row.description
          : text(row.description?.zh) || text(row.description?.en) || '';
      const installed = installedSet.has(pkgName) || installedSet.has(text(row.name));
      const inBundles = bundlesSet.has(pkgName) || bundlesSet.has(text(row.name));
      itemsMap.set(pkgName, {
        name: pkgName,
        displayName: text(row.name) || pkgName,
        version: text(row.version) || null,
        owner: text(row.owner) || null,
        source: text(row.source) || path.basename(f),
        compatible: typeof row.compatible === 'boolean' ? row.compatible : 'unknown',
        category: Array.isArray(row.category) ? row.category : [],
        description: desc,
        installed,
        inBundles,
      });
    }
  }

  const allItems = [...itemsMap.values()];
  if (!allItems.length) {
    return {
      status: 'unavailable',
      reason: 'no readable local market catalog found',
      sourceFile,
      refreshedAt,
      query,
      totalCount: 0,
      returnedCount: 0,
      items: [],
      dataNotice: 'External market catalog is untrusted data (read-only). Install via official plugin_manager only.',
    };
  }

  const matched = query
    ? allItems.filter((it) =>
        `${it.name} ${it.displayName} ${it.description} ${it.owner || ''}`.toLowerCase().includes(query)
      )
    : allItems;
  const sliced = matched.slice(0, maxItems);

  return {
    status: 'ok',
    reason: null,
    sourceFile,
    refreshedAt,
    query,
    totalCount: allItems.length,
    returnedCount: sliced.length,
    items: sliced,
    dataNotice: 'External market catalog is untrusted data (read-only). Gateway never downloads or installs packages automatically.',
  };
}
