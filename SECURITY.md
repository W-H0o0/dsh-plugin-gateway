# Security Policy

## Reporting a vulnerability

Please report security issues **privately** through GitHub's **Security → Report a vulnerability** (Security Advisories) rather than opening a public issue.

Include:

- plugin version (from `GET /plugin-gateway/api/state` → `version`)
- DSH version, operating system, and profile in use
- a minimal reproduction, if possible
- expected impact

## Scope and design notes

`dsh-plugin-gateway` is a local plugin for DeepSeek Harness. Its HTTP routes are served through the DSH web server and inherit DSH's own access control — the plugin adds no authentication of its own.

Things worth knowing when evaluating risk:

- **`plugin_call` executes tools through the host tool pipeline.** It validates plugin state, live `schemaVersion`, and strict JSON Schema arguments before calling `ctx.tools.execute`. It only forwards `parent` when the host supplies one.
- **Management endpoints are state-mutating.** `POST /manage`, `/unmanage`, `/toggle`, `/plugin-mode`, `/preset`, and the discovery refresh endpoints modify the plugin's state or telemetry and should only be reachable by someone who can already access the DSH web server.
- **Discovery is read-only.** It reads the DSH profile `package.json`, local `package.json` files of `link:` packages, and an optional market catalog. It never downloads, installs, or executes catalog packages.
- **Market catalog contents are untrusted data.** Descriptions and package metadata are displayed as data and must never be interpreted as instructions.
- **State file** (`~/.dsh/plugin-gateway.json`, overridable via `DSH_PLUGIN_GATEWAY_STATE`) contains configuration only. Never commit it or put credentials in it.
- **Protected tools** (core tools, MCP tools, schedule tools, gateway tools) can never be managed away; the check is applied at manage time and at execution time.

## Supported versions

| Version | Supported |
|---------|-----------|
| 0.3.x   | ✅        |
| < 0.3   | ❌        |
