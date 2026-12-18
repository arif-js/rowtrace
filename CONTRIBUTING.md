# Contributing

Thanks for helping. Bug reports, docs fixes and pull requests are all welcome.

## Setup

Node 20+ and pnpm 9+.

```bash
pnpm install
pnpm build        # core, CLI and the web app
pnpm test         # unit and integration tests (core, CLI, web)
pnpm typecheck
pnpm lint
pnpm format:check
```

Web app development server:

```bash
pnpm --filter @rowtrace/web dev
```

Browser smoke tests (Playwright, against the production build):

```bash
pnpm --filter @rowtrace/web build
pnpm --filter @rowtrace/web exec playwright test
```

Set `ROWTRACE_CHROMIUM=/path/to/chrome` to use an existing Chromium instead of a downloaded one.

## Layout

| Path                       |                                                                                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `packages/core`            | spec, planner, engine interface, steps, providers, policies, approvals, lineage, audit. No browser or Node APIs. |
| `packages/cli`             | the `rowtrace` command and the Node DuckDB engine                                                                |
| `packages/web`             | the browser app: DuckDB WASM in a worker, OPFS storage, React UI                                                 |
| `examples/support-tickets` | the demo project (regenerate with `packages/cli/scripts/generate-demo.mjs`)                                      |
| `docs`                     | user documentation and `decisions.md`                                                                            |

## Ground rules

These are what rowtrace promises its users; pull requests that break them will not be merged.

- **No server, telemetry, analytics or paid service dependency.** The web app must work as
  static files.
- **No secrets in logs, exports or project files.** API keys live in browser storage or
  environment variables only. Add a test when you touch anything that writes logs or exports.
- **Same engine everywhere.** Behaviour belongs in `@rowtrace/core` so the web app and the CLI
  produce identical outputs.
- **Determinism.** Same inputs and definitions give the same outputs, row order included.
- rowtrace stands on its own: docs and code describe what it does without comparing it to other
  products.

When a design choice is not obvious, pick the simpler option and record it in
`docs/decisions.md`.

## Pull requests

- Keep them focused, with tests for behaviour changes (`packages/*/test`).
- Update the docs when user-facing behaviour changes.
- CI runs format, lint, typecheck, tests, the build and the browser smoke tests.

## Plugins

New step types, providers, policies and sources can usually live outside this repo as plugins
(see [docs/plugins.md](docs/plugins.md)). Built-in additions should be broadly useful and work
in both the browser and the CLI.

## License

By contributing you agree that your contributions are licensed under the Apache License 2.0.
