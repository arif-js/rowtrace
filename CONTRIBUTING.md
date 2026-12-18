# Contributing to rowtrace

Thanks for your interest. Bug reports, docs fixes and focused pull requests are all welcome.

## Before you start

- **Bugs**: open an issue with steps to reproduce. A minimal `pipeline.yaml` (and a few rows of
  sample data) makes a fix much faster.
- **Features**: open an issue first to discuss the idea, so work isn't wasted on something that
  doesn't fit the project.
- **Security problems**: do not open an issue; see [SECURITY.md](SECURITY.md).

## Development setup

Requires Node 20+ and pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm --filter @rowtrace/web dev     # web app on http://localhost:5173
pnpm --filter rowtrace build        # CLI: node packages/cli/dist/bin.js --help
```

The repository is a pnpm workspace:

| Package         | What it is                                                                   |
| --------------- | ---------------------------------------------------------------------------- |
| `packages/core` | Engine, pipeline spec, DAG, planner, LLM providers, policies, lineage, audit |
| `packages/web`  | React app; DuckDB WASM in a Web Worker, OPFS projects                        |
| `packages/cli`  | `rowtrace` command; DuckDB for Node, `.rowtrace/` state                      |

Logic that both the web app and the CLI need belongs in `core`, which has no Node or browser
dependencies.

## Ground rules

These are promises rowtrace makes to its users; changes that break them will not be merged.

- **No server, telemetry, analytics or paid service dependency.** The web app must keep working
  as static files.
- **No secrets in logs, exports or project files.** API keys live in browser storage or
  environment variables only. Add a test when you touch anything that writes logs or exports.
- **Same engine everywhere.** The web app and the CLI must produce identical outputs.
- **Determinism.** The same inputs and definitions give the same outputs, row order included.

When a design choice is not obvious, pick the simpler option and record it in
[docs/decisions.md](docs/decisions.md).

## Before opening a pull request

Run what CI runs:

```bash
pnpm lint
pnpm format:check     # pnpm format to fix
pnpm build
pnpm typecheck
pnpm test
pnpm --filter @rowtrace/web exec playwright install chromium   # once
pnpm --filter @rowtrace/web e2e
```

- Add or update tests for behaviour changes. Tests that touch DuckDB run against real DuckDB.
- Keep pull requests focused: one fix or feature per PR.
- If you change the pipeline spec or a user-visible behaviour, update the docs in `docs/` and add
  a line to [CHANGELOG.md](CHANGELOG.md) under _Unreleased_.
- If a change affects step hashes or approval signatures, call it out in the PR description:
  it makes existing caches stale or approvals invalid for users.

## Plugins

New step types, providers, policies and sources can usually live outside this repository as
plugins (see [docs/plugins.md](docs/plugins.md)). Built-in additions should be broadly useful
and work in both the browser and the CLI.

## Regenerating the demo

The bundled demo in `examples/support-tickets` is generated:

```bash
pnpm --filter @rowtrace/core build && pnpm --filter rowtrace build
node examples/support-tickets/generate.mjs
```

## License

By contributing you agree that your contributions are licensed under the
[Apache License 2.0](LICENSE).
