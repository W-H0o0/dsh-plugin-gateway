# Changelog

## [0.4.0] - 2026-12-28

### Changed

- The panel now lists every installed plugin bundle: managed plugins keep their three-mode switches, and the remaining bundles appear under "其他已安装插件（未纳管 · 原样直通）" with their visible-tool count. Plugin names display as 中文名（英文包名）.
- The task acceptance bench now reports observed protocol-call rounds, reads the live gateway tool schemas, includes a catalog-first discovery task, and accepts portable `--repo`, `--usage-file`, and `--prod-state` inputs.
- Bench `netSavings` is now the measured raw-minus-gateway `input + output` difference. Estimated prompt savings remain a separate schema-size estimate, and missing `native-deferLoading` usage is reported as `unmeasured`.

### Fixed

- plugin_call now validates the full JSON Schema subset used by DSH plugins, including type arrays, const, anyOf, oneOf, allOf, nested required, patterns, and array constraints.
- Validation remains side-effect free and never injects schema defaults.
- Removed the unused inspect schema echo cache so live schema lookup has one source of truth.

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.3] - 2026-12-27

### Fixed

- The update check now survives GitHub's anonymous API rate limit: when `releases/latest` on `api.github.com` answers 403, it falls back to the web `releases/latest` redirect and reads the tag from `Location`. Both paths share the 6-hour cache and `?force=1`.

## [0.3.2] - 2026-12-27

### Added

- Update notice: `GET /plugin-gateway/api/update` compares the installed version with the latest GitHub release (`releases/latest`) and the panel shows a "有新版本 vX" banner with a link when one is available. Results are cached for 6 hours; `?force=1` bypasses the cache.
- The check is read-only (never downloads or installs). Set `DSH_PLUGIN_GATEWAY_NO_UPDATE_CHECK=1` to disable it.
- `check-v032.mjs` covers version comparison, cache/TTL/force, network failures, the opt-out switch, and the `/update` route.

### Changed

- `npm test` and CI now also run `check-v032.mjs`.

## [0.3.1] - 2026-12-26

### Changed

- `GET /plugin-gateway/api/discovery` serves the latest `toolInventory` from memory. The next state save removes legacy inventories from `telemetry.lastAssemble`.
- Assembly reuses tool definition byte counts through a cache capped at 1,024 entries.
- Desktop keeps `~/.dsh/plugin-gateway.json`; other profiles use `~/.dsh/plugin-gateway.<profile>.json`. `DSH_PLUGIN_GATEWAY_STATE` still overrides the path.
- `npm test` and CI now run `check-v031.mjs` alongside the three existing suites.

### Fixed

- When the state file's modification time changes, the gateway reloads it and merges the incoming configuration patch or telemetry delta before saving.
- `plugin_call` preserves structured results and renders image, audio, resource, and text blocks after the gateway header. String results retain their existing format.

### Security

- All POST routes reject untrusted `Origin` or fallback `Referer` headers (403) and non-JSON content types (415). Local requests without origin headers and read-only GET routes remain supported.

## [0.3.0] - 2026-12-26

### Added

- Read-only discovery with three separate collections: running fibers, installed packages, downloadable market catalog.
- `GET /plugin-gateway/api/discovery` and manual-refresh endpoints `POST /plugin-gateway/api/discovery/refresh` and `POST /plugin-gateway/api/discovery/market-refresh`.
- Honest tool ownership attribution with evidence fields; `publicOwnerApiStatus: "unverified-no-public-api"`.
- Explicit owner opt-in management: `POST /plugin-gateway/api/manage` and `POST /plugin-gateway/api/unmanage`, stored in `managedCustom`.
- Sidebar panel with four tabs: Running Plugins, Installed Packages, Downloadable Catalog (read-only), Tool Attribution Evidence.
- `check-v03.mjs` (10 scenarios) and `check-portable.mjs` (foreign plugin set portability).
- Unknown read/write direction stays `unknown` and is surfaced in telemetry.

### Changed

- Unmanaged plugins now pass through untouched by default; newly discovered plugins are never auto-managed.
- Protected tools are rejected at manage time and at execution time.
- README rewritten with installation and portability instructions.

## [0.2.0] - 2026-12-26

### Added

- Per-plugin live counters separated into declared / registered / visible / removed, with read/write/unknown breakdown.
- `loadState` per plugin (`loaded` / `not-loaded` / `unobserved`); unloaded plugins are excluded from savings.
- Real `schemaBytes` per registered tool and Top-12 largest tool definitions in `lastAssemble.topTools`.
- Scope recorded with each assembly sample; `version` read from `package.json`.

### Changed

- State file is validated and sanitized on load: a corrupt or unparseable file forces `enabled: false` with `loadError`; a missing file keeps first-run defaults.
- `savedBytes` is reported as measured, `savedEstTokens` as estimate.

### Fixed

- `plugin_call` no longer registers with an `anyOf` output schema (not supported by `assertSupportedJsonSchema`); uses `oneOf` instead.
- Web routes attach through `ctx.get?.('webServer')` so cordis does not throw on an uninjected property.

## [0.1.1] - 2026-12-26

### Fixed

- Tool definitions use the native `output { schema, render }` contract.
- Observation moved to the correct layer in `llm/stream`.
- `ctx.tools.execute` `parent` argument is only forwarded when `exec.parent !== undefined`.
- Disabled gateway no longer records native observations as raw/native.

## [0.1.0] - 2026-12-26

### Added

- Initial unified plugin gateway: on-demand schema exposure via `system-prompt/assemble` waterfall hook.
- Fixed gateway tools `plugin_inspect` and `plugin_call` with live schema version checks.
- Protected-tool list (core tools, MCP tools, schedule tools, gateway tools).
- State file, presets, plugin modes (`always` / `on-demand` / `off`), baseline telemetry.
- Web API routes and sidebar panel skeleton.
