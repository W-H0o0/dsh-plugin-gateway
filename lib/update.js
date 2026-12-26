// Read-only update notice against GitHub Releases.
// Never downloads or installs anything; the caller only displays the result.

const RELEASES_LATEST = 'https://api.github.com/repos/W-H0o0/dsh-plugin-gateway/releases/latest';
const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 4000;

let cache = null; // { at, result }
let inflight = null;

function updateCheckDisabled() {
  const v = String(process.env.DSH_PLUGIN_GATEWAY_NO_UPDATE_CHECK || '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

// Numeric comparison of dotted version parts ("v1.2.3" → 1,2,3).
// Good enough for release tags vX.Y.Z; a pre-release suffix is ignored.
export function compareVersions(a, b) {
  const parse = (v) =>
    String(v || '')
      .trim()
      .replace(/^v/i, '')
      .split(/[.+-]/)
      .map((x) => {
        const n = parseInt(x, 10);
        return Number.isFinite(n) ? n : 0;
      });
  const pa = parse(a);
  const pb = parse(b);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

export function getCachedUpdate() {
  return cache ? cache.result : null;
}

export function resetUpdateCache() {
  cache = null;
  inflight = null;
}

export async function checkUpdate({
  current,
  force = false,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  ttlMs = DEFAULT_TTL_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const checkedAt = new Date(now()).toISOString();
  const base = { current, latest: null, url: null, releaseName: null, publishedAt: null, checkedAt };
  if (updateCheckDisabled()) {
    return { ...base, status: 'disabled' };
  }
  if (!force && cache && now() - cache.at < ttlMs) {
    return { ...cache.result, cached: true };
  }
  if (inflight && !force) return inflight;

  const run = (async () => {
    try {
      if (typeof fetchImpl !== 'function') throw new Error('fetch unavailable');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      timer.unref?.();
      let res;
      try {
        res = await fetchImpl(RELEASES_LATEST, {
          headers: {
            'user-agent': `dsh-plugin-gateway/${current || '0.0.0'}`,
            accept: 'application/vnd.github+json',
          },
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : 'no response'));
      const data = await res.json();
      const latest = typeof data?.tag_name === 'string' ? data.tag_name.replace(/^v/i, '') : '';
      if (!latest) throw new Error('release has no tag_name');
      const cmp = compareVersions(latest, current);
      return {
        ...base,
        latest,
        url: typeof data.html_url === 'string' ? data.html_url : null,
        releaseName: typeof data.name === 'string' ? data.name : null,
        publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
        status: cmp > 0 ? 'update-available' : 'up-to-date',
      };
    } catch (err) {
      return { ...base, status: 'error', error: String(err?.message || err) };
    }
  })();

  inflight = run;
  try {
    const result = await run;
    cache = { at: now(), result };
    return result;
  } finally {
    if (inflight === run) inflight = null;
  }
}
