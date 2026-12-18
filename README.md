# rowtrace

[![CI](https://github.com/arif-js/rowtrace/actions/workflows/ci.yml/badge.svg)](https://github.com/arif-js/rowtrace/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

Local-first data pipelines in your browser, with governed LLM steps: every call is logged, every
prompt is versioned, and every change is approved before it reaches final results.

> [!NOTE]
> rowtrace is early (0.x). The pipeline format is versioned and migrated, but expect rough edges
> and occasional breaking changes between minor versions; see [CHANGELOG.md](CHANGELOG.md).

Pipeline definitions are a single `pipeline.yaml`. The same file runs in the browser and on the
command line, so you can explore locally and ship the exact pipeline to CI.

- **Local first.** CSV, Parquet and JSON files, computed tables, the call log and run history all
  live in your browser (Origin Private File System, IndexedDB fallback). There is no server.
- **Your keys, your provider.** LLM calls go straight from the browser to Anthropic, OpenAI or any
  OpenAI-compatible endpoint, with a key you supply. Keys are never written to projects, exports,
  logs or audit reports.
- **Governed by default.** PII masking, a model allowlist, a per-run cost budget and row limits run
  before every call. Draft prompts only run as previews until a named person approves them.
- **Auditable.** Every call records the exact (masked) prompt, the response, tokens, cost and
  latency. Every run produces an HTML/JSON audit report.

## Try it

Open the demo project in the hosted app (no API key needed): **https://arif-js.github.io/rowtrace/**

The demo ships 500 synthetic support tickets and a finished run, so you can inspect the pipeline,
the classification results and the call log immediately.

## Quick start

Requires Node 20+ and pnpm 10 (`corepack enable`).

```bash
pnpm install

# web app (http://localhost:5173)
pnpm --filter @rowtrace/web dev

# CLI
pnpm --filter rowtrace build
node packages/cli/dist/bin.js --help
```

### Web app

Create a project, import a CSV/Parquet/JSON file, add SQL and transform steps on the canvas, then
add an LLM step. Preview a draft prompt on a sample, approve it, and run the whole pipeline. Open
the bottom tabs to inspect the data, the column lineage, the call log, run history, policies and
the raw `pipeline.yaml`.

### CLI

The CLI runs the same engine on DuckDB for Node. A project exported from the web app
(`Export → Project zip (with call log and cache)`) runs unchanged.

```bash
npx rowtrace validate              # schema, graph and column checks (against the real data)
npx rowtrace plan                  # what is stale, why, and the estimated LLM cost
npx rowtrace run                   # run stale steps
npx rowtrace approve classify --by "Ada Lovelace" --note "checked 25 preview rows"
npx rowtrace report latest         # write the audit report (HTML and JSON)
```

See [docs/cli.md](docs/cli.md) for every command, flag, exit code and the `.rowtrace/` folder.

## How it works

A pipeline is a DAG of datasets and steps:

```yaml
version: 1
name: support-ticket-triage
datasets:
  tickets_raw: { source: file, path: data/tickets.csv, format: csv }
steps:
  - id: clean
    type: sql
    inputs: [tickets_raw]
    output: tickets_clean
    sql: SELECT id, subject, body FROM tickets_raw WHERE body IS NOT NULL
  - id: classify
    type: llm
    inputs: [tickets_clean]
    output: tickets_tagged
    row_key: id
    provider: anthropic
    model: claude-haiku-4-5
    prompt: 'Classify: {{subject}} / {{body}}'
    output_schema:
      type: object
      properties:
        category: { type: string, enum: [billing, bug, shipping, account, other] }
        urgency: { type: integer, minimum: 1, maximum: 5 }
      required: [category, urgency]
policies:
  models_allowed: [claude-haiku-4-5]
  pii: { mode: mask, detect: [email, phone, credit_card] }
  budget_usd_per_run: 5
```

Each step has a content hash. A run only recomputes steps whose definition or inputs changed, and
LLM rows already answered for the same step signature come from a row cache &mdash; so reruns are
free and reproducible, and a fully cached project runs with no API key at all.

## Documentation

- [docs/getting-started.md](docs/getting-started.md) &mdash; a first pipeline in the browser and the CLI
- [docs/spec.md](docs/spec.md) &mdash; `pipeline.yaml` reference
- [docs/llm-steps.md](docs/llm-steps.md) &mdash; prompts, structured output, caching, retries, previews
- [docs/policies.md](docs/policies.md) &mdash; PII masking, budgets, model allowlist, row limits
- [docs/approvals.md](docs/approvals.md) &mdash; how approval works and how to make it a review gate
- [docs/lineage.md](docs/lineage.md) &mdash; column lineage through SQL, transforms and LLM steps
- [docs/cli.md](docs/cli.md) &mdash; commands, flags, exit codes, environment variables
- [docs/self-hosting.md](docs/self-hosting.md) &mdash; static hosting, DuckDB extensions, base paths, local models
- [docs/plugins.md](docs/plugins.md) &mdash; custom step types, providers, policies and sources
- [docs/security.md](docs/security.md) &mdash; the security model and its limits
- [docs/decisions.md](docs/decisions.md) &mdash; design decisions and the reasons for them
- [docs/examples/rowtrace-ci.yml](docs/examples/rowtrace-ci.yml) &mdash; GitHub Actions workflow that
  validates, plans and runs a pipeline, and fails on unapproved steps

## Repository layout

| Package         | What it is                                                                   |
| --------------- | ---------------------------------------------------------------------------- |
| `packages/core` | Engine, pipeline spec, DAG, planner, LLM providers, policies, lineage, audit |
| `packages/web`  | React app; DuckDB WASM in a Web Worker, OPFS projects                        |
| `packages/cli`  | `rowtrace` command; DuckDB for Node, `.rowtrace/` state                      |
| `examples/`     | The bundled demo project (`support-tickets`) and its generator               |

## Development

```bash
pnpm lint          # eslint
pnpm format:check  # prettier
pnpm build         # build core, cli and web (downloads DuckDB extensions)
pnpm typecheck     # tsc for every package
pnpm test          # unit and integration tests (core, cli, web)
pnpm --filter @rowtrace/web e2e   # Playwright smoke tests against the production build
```

CI runs lint, format check, build, typecheck, unit tests and the Playwright suite; the web app is
deployed to GitHub Pages on `main`, and tagged releases publish `@rowtrace/core` and `rowtrace`
to npm. The bundled demo can be regenerated with `node examples/support-tickets/generate.mjs`
after building core and the CLI.

## Contributing

Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md) and the
[code of conduct](CODE_OF_CONDUCT.md). Please report security problems privately as described in
[SECURITY.md](SECURITY.md).

## License

[Apache 2.0](LICENSE). See [NOTICE](NOTICE) for third-party attributions.
