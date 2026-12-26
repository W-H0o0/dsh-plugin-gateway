# Contributing to dsh-plugin-gateway

Thanks for looking at this project! Contributions of all sizes are welcome — bug reports, docs fixes, and code.

## Ground rules

- **Zero runtime dependencies**: the plugin runs as plain ESM inside DeepSeek Harness with host-provided services only. Do not add `node_modules` or a build step to the plugin folder.
- **Never add `anyOf` to tool output schemas**: `assertSupportedJsonSchema` only supports `type`, `oneOf`, `properties`, `required`, `additionalProperties`, `items`, `enum`, `const` (and annotations). `anyOf` makes the tool silently fail to register.
- **Always await `next()`** in `system-prompt/assemble` hooks before filtering, so the gateway composes with other prompt/tool plugins.
- **Fail safe**: a corrupt or unreadable state file must leave the gateway disabled with a `loadError`, never silently enabled.
- **Do not claim unverified facts**: host internal fields (fibers, traces) are clues, not public API; metrics must distinguish measured bytes from estimated tokens.

## Development setup

- Node.js >= 20 (developed on Node 24.22.1)
- Windows or Linux

Run the checks:

```powershell
node --check index.js
node --check client.js
node --check lib/config.js
node --check lib/registry.js
node --check lib/schema.js
node --check lib/discovery.js
node check-gateway.mjs
node check-v03.mjs
node check-portable.mjs
```

All three check scripts must exit 0 before a pull request is opened.

## Reporting bugs and requesting features

Use the GitHub issue templates under `.github/ISSUE_TEMPLATE/`. Include:

- plugin version (from `GET /plugin-gateway/api/state` → `version`)
- DSH version and operating system
- steps to reproduce, expected vs. actual behavior
- relevant excerpts from the state file (`~/.dsh/plugin-gateway.json`) with secrets removed

## Pull requests

- Keep changes focused; one feature or fix per PR.
- Update `CHANGELOG.md` under an `Unreleased` heading.
- Update `README.md` when behavior, API routes, or configuration change.
- Add or adjust a check in `check-*.mjs` for non-trivial logic changes.
- Describe what was tested and how.

## Code style

- ESM only; no external dependencies.
- Prefer small pure helpers in `lib/` and keep `index.js` for wiring and hooks.
- Client code in `client.js` must rely only on host slots and the plugin's own HTTP routes.
