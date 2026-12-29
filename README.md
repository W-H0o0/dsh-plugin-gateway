# dsh-plugin-gateway

English | [简体中文](./README.zh-CN.md)

Lightweight unified plugin gateway for **DeepSeek Harness (DSH)** — expose big plugin tool schemas on demand, call them through the host tool pipeline, and discover installed / running plugins read-only.

![version](https://img.shields.io/badge/version-0.4.0-blue)
![license](https://img.shields.io/badge/license-MIT-green)
![node](https://img.shields.io/badge/node-%3E%3D20-339933)
![dsh](https://img.shields.io/badge/DSH-web%20profile-7c3aed)

## Table of Contents

- [Highlights](#highlights)
- [What's New in v0.4.0](#whats-new-in-v040)
- [What's New in v0.3.3](#whats-new-in-v033)
- [What's New in v0.3.2](#whats-new-in-v032)
- [What's New in v0.3.1](#whats-new-in-v031)
- [Discovery and Management](#discovery-and-management)
- [Architecture & Guardrails](#architecture--guardrails)
- [HTTP API](#http-api)
- [Install on Another DSH](#install-on-another-dsh)
- [Quick Start](#quick-start)
- [Panel](#panel)
- [Configuration](#configuration)
- [Other Plugin Sets (Portability)](#other-plugin-sets-portability)
- [Honest Accounting](#honest-accounting)
- [Development & Testing](#development--testing)
- [Known Limitations](#known-limitations)
- [Contributing](#contributing)
- [Security](#security)
- [License](#license)

## Highlights

- **On-demand tool schemas**: managed plugin tools are removed from `system-prompt/assemble` tool lists; the model calls `plugin_inspect` → `plugin_call` only when needed.
- **Host-pipeline execution**: `plugin_call` validates live `schemaVersion` and strict JSON Schema arguments before executing through `ctx.tools.execute(...)` — zero side effects on mismatch.
- **Read-only discovery**: running plugins, installed packages, and an optional manually-refreshed market catalog, kept as three separate collections.
- **Explicit owner opt-in**: newly discovered plugins stay unmanaged passthrough until a human confirms a plugin name + tool list.
- **Hard protection**: core / gateway / MCP / schedule tools can never be managed away.
- **Fail-safe state**: a corrupt or unparseable state file forces the gateway `enabled: false` with `loadError` instead of silently enabling.
- **Zero runtime dependencies**: plain ESM, no `node_modules`, no build step.

## What's New in v0.4.0

- `plugin_call` now validates the JSON Schema subset used by DSH, including nested objects, type arrays, `const`, `enum`, `anyOf` / `oneOf` / `allOf`, patterns, and array limits, without injecting defaults.
- Added the task-level acceptance bench. It measures raw versus gateway success rate, observed protocol calls (`plugin_inspect` / `plugin_call`), live gateway tool schemas, schema mismatch and invalid-argument side effects, mode switching, and evidence produced by a real `system-prompt/assemble` invocation.
- The bench accepts `--repo`, `--samples`, `--round-budget`, `--usage-file`, and `--prod-state`. Provider usage is never fabricated; `netSavings` is the measured raw-minus-gateway `input + output` difference. The `native-deferLoading` slot is explicitly marked `unmeasured` until a real sample is supplied.

## What's New in v0.3.3

- **Update check survives GitHub API rate limits**: when `api.github.com/.../releases/latest` answers 403 (anonymous quota exhausted), the checker falls back to the web `https://github.com/W-H0o0/dsh-plugin-gateway/releases/latest`, reads the `302 Location` (`.../releases/tag/vX.Y.Z`) and still reports the latest version. Both paths share the 6-hour cache and `?force=1`.

## What's New in v0.3.2

- **Update notice in the panel**: on load, the panel calls `GET /plugin-gateway/api/update`, which compares the installed version with the latest GitHub Release (`releases/latest`) and shows a "有新版本 vX (current vY)" banner with a link when one is available. Results are cached for 6 hours; `?force=1` bypasses the cache.
- Read-only check; it never downloads or installs. Set `DSH_PLUGIN_GATEWAY_NO_UPDATE_CHECK=1` to turn the network check off completely.
- 4-second timeout; failures return `status: "error"` and the panel stays silent.

## What's New in v0.3.1

- **Smaller state files**: `GET /plugin-gateway/api/discovery` serves the latest `toolInventory` and its sample metadata from memory. After a restart, the inventory stays empty until the next enabled assembly. The next save removes any legacy inventory from `telemetry.lastAssemble`. A cache of up to 1,024 entries reuses byte counts for unchanged tool definitions.
- **Separate profiles**: desktop keeps its existing file. Web and other profiles get their own [state files](#configuration). Before writing, the gateway checks for external edits and merges local changes.
- **Structured results**: `plugin_call` still prefixes strings with the gateway header. For objects and arrays, it returns the original value in `result` alongside `header` and call metadata. The renderer puts the header before image, audio, resource, and text blocks, whether returned as an array or in `result.content`.
- **Write requests**: all seven POST routes check the request's origin and content type. See [HTTP API](#http-api) for accepted headers.

## Discovery and Management

1. **Three Separated Collections (Never Mixed)**
   - **Running Plugins (`runningFibers`)**: read-only scan of `ctx.registry.values()` — never mutates `ctx.registry` and never wraps/monkey-patches `ctx.tools.register`; refreshed on every discovery query so uninstall/reload reflects immediately.
   - **Installed Packages (`installedPackages`)**: read-only scan of the DSH profile `package.json` (`dependencies` vs `dsh.profile.bundles`), reading local `package.json` metadata for `link:` entries without importing or executing package code.
   - **Downloadable Market Catalog (read-only, manual refresh only)**: never loaded at startup or on routine `GET /state` / `GET /discovery`. Only read on an explicit **手动刷新可下载目录** (`POST /plugin-gateway/api/discovery/market-refresh`, or `refresh` with `includeMarket: true`). Descriptions are untrusted data; the gateway never auto-downloads, installs, or executes catalog packages.
2. **Honest Attribution & Evidence**
   - Reports `publicOwnerApiStatus: "unverified-no-public-api"` — never claims `traceable` or internal fiber fields as a stable public API.
   - Every observed pre-filter tool carries `{ owner, candidateOwner, evidence, confidence, readOnly, bytes, protected, managed, sessionScope, phase, configVersion, sampledAt }`.
   - Prefix heuristics stay `owner: "unknown"`, `evidence: "prefix-candidate"`, `confidence: "candidate-only"`, and are never auto-managed.
   - Undeclared read/write direction is reported as `readOnly: "unknown"` (`unknownRegistered` / `unknownReadOnly`), never assumed.
3. **Default Passthrough + Explicit Manual Opt-In**
   - Newly discovered and newly installed plugins stay unmanaged passthrough (untouched in `system-prompt/assemble`).
   - Only an explicit `POST /plugin-gateway/api/manage` (panel **确认纳管**) adds a custom plugin to `managedCustom` (default `on-demand`), making it inspectable/callable through the gateway.
   - `POST /plugin-gateway/api/unmanage` removes a custom entry and restores passthrough immediately.
   - Protected tools (`plugin_inspect`, `plugin_call`, `pwsh`, `read`/`write`/`edit`/`glob`/`grep`, `mcp__*`, `schedule_*`, …) are rejected at manage time and at execution time.

## Architecture & Guardrails

- **Expose Gate (`system-prompt/assemble`)**: waterfall hook that calls `await next()` first (coexists with `dsh-purge`, never touches `sections`). Filters only managed plugins set to `on-demand` or `off`, preserving tool order and hard-protecting core/gateway/MCP tools.
- **Fixed Gateway Tools (`plugin_inspect`, `plugin_call`)**: registered with the native DSH `output { schema, render }` contract (no runtime import of `@deepseek-ai/dsh-tools`). Output schemas avoid `anyOf` (use `oneOf` / plain `object` only, because `assertSupportedJsonSchema` rejects `anyOf`).
  - `plugin_inspect`: live per-agent (`exec.agent`) lookup; computes a live `schemaVersion` from the current `definition.parameters` on every call.
  - `plugin_call`: rejects `off` / unknown / unmanaged plugins; validates live `schemaVersion` and strict argument schema BEFORE execution; executes exclusively via `ctx.tools.execute(...)` and only forwards `parent` when `exec?.parent !== undefined`.
- **Web routes** attach via `ctx.get?.('webServer')` so Cordis can safely handle an optional web server.

## HTTP API

GET routes remain available for inspection. For POST requests, the gateway checks `Origin`, falling back to `Referer` only when `Origin` is absent. It accepts HTTP or HTTPS on `127.0.0.1`, `localhost`, or `[::1]` with an optional port, plus `dsh-app://`, `app://`, and `file://`. Other origins return `403 FORBIDDEN_ORIGIN`.

When present, `Content-Type` must specify `application/json` or the gateway returns `415 UNSUPPORTED_CONTENT_TYPE`. Local `curl` requests can omit `Origin` and `Referer`. Use `-H 'Content-Type: application/json'` for a JSON body, or omit the content type for an empty POST.

```
GET  /plugin-gateway/api/state
GET  /plugin-gateway/api/baseline
GET  /plugin-gateway/api/discovery
GET  /plugin-gateway/api/update[?force=1]
POST /plugin-gateway/api/discovery/refresh        { includeMarket?, q?, limit? }
POST /plugin-gateway/api/discovery/market-refresh { q?, limit? }
POST /plugin-gateway/api/manage                   { plugin, tools, readOnlyTools?, writeTools?, mode?, summary?, evidence? }
POST /plugin-gateway/api/unmanage                 { plugin }
POST /plugin-gateway/api/toggle                   { enabled }
POST /plugin-gateway/api/plugin-mode              { plugin, mode }
POST /plugin-gateway/api/preset                   { preset }
```

## Install on Another DSH

Plain ESM, zero runtime dependencies outside DSH host services `tools` and `systemPrompt` (and optional `webServer`). No `node_modules` inside the plugin folder, no build step.

### Option 1: DSH CLI (Recommended — zero manual JSON edits)

```bash
# Desktop profile (from GitHub)
dsh plugin --profile desktop add github:W-H0o0/dsh-plugin-gateway

# Or web profile
dsh plugin --profile web add github:W-H0o0/dsh-plugin-gateway

# Or from a local extracted directory
dsh plugin --profile desktop add /absolute/path/to/dsh-plugin-gateway
```

Uninstall:

```bash
dsh plugin --profile desktop remove dsh-plugin-gateway
```

### Option 2: BOM-free Installer Script (for ZIP / local clone)

If you downloaded the ZIP or cloned [W-H0o0/dsh-plugin-gateway](https://github.com/W-H0o0/dsh-plugin-gateway), run the bundled zero-dependency installer inside the folder. It backs up your profile `package.json`, strips any existing UTF-8 BOM, writes clean UTF-8 (no BOM), adds `dependencies` + `dsh.profile.bundles`, and creates the `node_modules` junction/symlink automatically:

```bash
node install.mjs                       # default: ~/.dsh/profiles/desktop
node install.mjs --profile web         # or web profile
node install.mjs --uninstall           # clean uninstall
node install.mjs --fix-bom             # strip UTF-8 BOM from profile package.json only
```

### Option 3: Ask DSH Directly

Paste this prompt into a DSH conversation:

> Please install `dsh-plugin-gateway` from `https://github.com/W-H0o0/dsh-plugin-gateway` into my current profile (`desktop` or `web`) using `dsh plugin add` or `node install.mjs` (UTF-8 without BOM), then tell me to restart DSH.

### Option 4: Manual Edit & Windows UTF-8 BOM Troubleshooting

If you edit `~/.dsh/profiles/desktop/package.json` manually:
1. Copy this folder into e.g. `<DSH_HOME>/plugins/dsh-plugin-gateway`.
2. Add `"dsh-plugin-gateway": "link:<absolute path with forward slashes>"` under `dependencies`, and append `"dsh-plugin-gateway"` to `dsh.profile.bundles`.
3. Create a directory junction/symlink at `~/.dsh/profiles/desktop/node_modules/dsh-plugin-gateway` pointing to the plugin folder.
4. Restart DSH and verify `GET http://127.0.0.1:<gui-port>/plugin-gateway/api/state` returns `version: "0.4.0"` and the sidebar shows **插件网关**.

> **Windows warning (`Unexpected token '\uFEFF'`)**: Windows PowerShell 5.1 `Set-Content -Encoding UTF8` / `Out-File -Encoding UTF8` and legacy Notepad can add a UTF-8 BOM that breaks `JSON.parse()` on DSH boot. If DSH fails to start with that error, run `node install.mjs --fix-bom` or fix it in PowerShell:
> ```powershell
> $p = "$env:USERPROFILE\.dsh\profiles\desktop\package.json"
> $txt = [System.IO.File]::ReadAllText($p).TrimStart([char]0xFEFF)
> [System.IO.File]::WriteAllText($p, $txt, (New-Object System.Text.UTF8Encoding($false)))
> ```

## Quick Start

1. Open the sidebar panel **插件网关**, or query the API:

```bash
curl -s http://127.0.0.1:<gui-port>/plugin-gateway/api/state
curl -s http://127.0.0.1:<gui-port>/plugin-gateway/api/discovery
```

2. Confirm a plugin's tools (panel **工具归属证据表** tab, or API):

```bash
curl -s -X POST http://127.0.0.1:<gui-port>/plugin-gateway/api/manage \
  -H 'content-type: application/json' \
  -d '{"plugin":"my-plugin","tools":["tool_a","tool_b"],"mode":"on-demand","summary":"my plugin"}'
```

3. From the model side:

```json
plugin_inspect({ "plugin": "my-plugin" })
```

returns `actions[]` with `actionId`, `schemaVersion`, `parameters`; then:

```json
plugin_call({
  "plugin": "my-plugin",
  "actionId": "tool_a",
  "schemaVersion": "<from inspect>",
  "arguments": {}
})
```

## Panel

Sidebar entry **插件网关** with four tabs:

| Tab | Content |
|---|---|
| 运行中插件 | Read-only list of runtime fibers |
| 已安装包 | Profile `dependencies` vs `bundle` state; unmanaged rows marked 「未纳管 · 原样直通」 |
| 可下载目录（只读） | Market catalog, only after manual refresh |
| 工具归属证据表 | Tool owner evidence, candidate-only attribution, manual opt-in management |

## Configuration

`DSH_PLUGIN_GATEWAY_STATE` overrides the state path verbatim. Otherwise the gateway uses `DSH_PROFILE`, then the last directory name in `DSH_PROFILE_DIR`, then `desktop`.

| Profile | State file |
|---|---|
| `desktop` (default) | `~/.dsh/plugin-gateway.json` |
| `web` | `~/.dsh/plugin-gateway.web.json` |
| Other profiles | `~/.dsh/plugin-gateway.<profile>.json` (characters outside `[a-zA-Z0-9._-]` become `_`) |

If the file's modification time changes since the last read, the gateway reloads the file before applying the local configuration patch or telemetry delta. This check does not lock the file against simultaneous writes.

- **Modes** per plugin: `always` (in context), `on-demand` (gateway-managed, call via `plugin_call`), `off` (hidden and call rejected).
- **Presets**: `pilot-safe` / `chat-slim` / `passthrough-all` (suggestions for the author's builtin manifests only).
- **Missing state file** = first-run defaults (`enabled: true`, preset `pilot-safe`).
- **Corrupt / unparseable state file** → forced `enabled: false` + `loadError`; invalid `managedCustom` entries (including protected tools) are dropped during sanitization.
- **Discovery directories**: `DSH_PROFILE_DIR` (default `~/.dsh/profiles/desktop`) and `DSH_MARKET_DIR` (default `~/.dsh/dsh-market`).

### Offline recovery (one-key bypass)

1. Edit the active profile's state file above and set `"enabled": false`.
2. Restart DSH.
3. Verify `GET /plugin-gateway/api/state` reports `enabled: false` and previously hidden tools are back in the tool list.

## Other Plugin Sets (Portability)

- Enforcement is plugin-agnostic: filtering and `plugin_call` work purely by tool names from managed manifests; nothing hardcodes this machine's plugins.
- `BUILTIN_MANIFESTS` (`dsh-prime-memory`, `dsh-labnana`, `dsh-purge-community`) and the `pilot-safe` / `chat-slim` presets are default suggestions from the author's machine. If a machine lacks those plugins they show as `not-loaded` rows with 0 registered tools, filter nothing, and contribute 0 to `savedBytes`.
- Manage a different plugin set via the **工具归属证据表** tab: tick confirmed tools, type the plugin name, click **确认纳管**. Attribution the read-only scan cannot prove stays `unknown` and is never auto-managed.
- `ALWAYS_PROTECTED_TOOLS` (see `lib/registry.js`) covers the usual DSH core names (`pwsh`, `ops_bash`, `read`, `write`, `edit`, `glob`, `grep`, `run_code`, `present`, `todo_write`, `subagent`, `memory_search`, `memory_write`, `send_meme`, `save_token_expand`, `plugin_inspect`, `plugin_call`). Extra core tools on another machine are not auto-protected — keep them out of managed lists or add them in `lib/registry.js`.
- `mcp__*` and `schedule_*` prefixes are always protected.

## Honest Accounting

- Four separate counts per managed plugin (`declaredCount`, `registeredCount`, `visibleCount`, `removedCount`), plus `readOnlyRegistered` / `writeRegistered` / `unknownRegistered` and real `schemaBytes` from the latest real `system-prompt/assemble` scope.
- `loadState === 'not-loaded'` plugins are excluded from savings.
- `savedBytes` is measured; `savedEstTokens` (`bytes / 4`) is an estimate — not proven billing savings until same-task, same-plugin-set `raw` / `native-deferLoading` / `gateway` baselines are collected. Empty baseline buckets display as `尚无样本`.
- The baseline for `native-deferLoading` only records when the host actually exposes deferred tool definitions; `cacheWriteTokens` may be `unmeasured`.

## Development & Testing

Requires Node.js >= 20 (developed on Node 24.22.1 with DSH). Run `npm test` for all regression scripts.

```powershell
node --check index.js
node --check client.js
node --check lib/config.js
node --check lib/registry.js
node --check lib/schema.js
node --check lib/discovery.js
node --check lib/update.js
node --check bench/bench-tasks.mjs
node check-gateway.mjs   # 7 scenarios: output contract, parent rule, multi-provider usage
node check-v03.mjs       # 10 scenarios: 3-collection discovery, honest attribution, opt-in manage/unmanage, unload refresh, corrupt fail-safe, client smoke
node check-portable.mjs  # cross-plugin-set portability: fresh state, arbitrary plugin manage, inspect/call, filter, unmanage
node check-v031.mjs      # memory-only inventory, profile isolation, external edits, rich output, POST guards
node check-v032.mjs      # update check, cache TTL, force refresh, failures, opt-out
node check-v040-schema.mjs # JSON Schema validation and plugin_call side-effect cases

# Task acceptance bench; it uses local deterministic fixtures and never calls a remote model.
node bench/bench-tasks.mjs --repo="$PWD" --samples=5
# Add measured provider usage only when you have it:
node bench/bench-tasks.mjs --repo="$PWD" --usage-file=usage.json --assert
```

Project layout:

```
dsh-plugin-gateway/
├── index.js                 # plugin entry: hooks, gateway tools, web routes
├── client.js                # sidebar panel (uses host slots)
├── cordis.patch.yml         # DSH bundle patch (inserts plugin-gateway)
├── install.mjs              # BOM-free DSH profile installer / uninstaller / BOM fixer
├── package.json
├── bench/
│   └── bench-tasks.mjs     # deterministic task-level acceptance bench
├── lib/
│   ├── config.js            # state file validation, telemetry, managePlugin
│   ├── registry.js          # manifests, presets, protection list, validation
│   ├── schema.js            # schemaVersion fingerprint + strict argument validation
│   ├── discovery.js         # read-only fiber / package / market scanning
│   └── update.js            # update check and release metadata
├── check-gateway.mjs
├── check-v03.mjs
├── check-portable.mjs
├── check-v031.mjs
├── check-v032.mjs
├── check-v040-schema.mjs
├── README.md
├── README.zh-CN.md
├── CHANGELOG.md
├── CONTRIBUTING.md
├── SECURITY.md
└── LICENSE
```

## Known Limitations

- Tool ownership attribution has no verified public API (`unverified-no-public-api`); candidate ownership is a clue only.
- The market catalog is only displayed, never installed.
- The local task bench measures protocol-call rounds and deterministic plugin behavior. It cannot invent provider billing usage; pass a measured usage file to evaluate `netSavings`. Real `native-deferLoading` usage remains `unmeasured` until the host supplies that bucket.
- Panel mounting has been verified only through syntactic/behavioral tests (client smoke test) in a headless environment.
- No second real machine has been tested yet; portability is covered by `check-portable.mjs` with a synthetic foreign plugin set.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 YG
