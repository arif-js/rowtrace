# rowtrace

Local-first data pipelines that run entirely in your browser, with governed LLM steps: every
call logged, every prompt versioned, every change approved before it reaches final results.

![rowtrace: a pipeline on the canvas, the call log, an approved LLM step and the data preview](docs/assets/demo.gif)

**Try it:** [arif-js.github.io/rowtrace](https://arif-js.github.io/rowtrace/) → _Open demo
project_. No account, no install, no API key needed for the demo.

Your data never leaves your machine except for the rows an LLM step sends to the model
provider you chose, with your own key, directly from your browser. There is no rowtrace server.

## What you can do

- **Build pipelines visually or in YAML.** Import CSV, Parquet or JSON files, then chain SQL,
  transform (filter, select, rename, formula, join, group, sort, limit, dedupe) and LLM steps on
  a canvas. Everything is stored as a readable `pipeline.yaml` you can commit and review.
- **Run LLM prompts over every row, safely.** Templates with `{{column}}` placeholders,
  structured JSON output with validation, batching, concurrency, retries with backoff, and a
  row-level cache so unchanged rows are never sent twice.
- **See every call.** The call log records each request: the prompt exactly as sent (after
  masking), the raw response, parsed output, tokens, cost and latency, including failures and
  cache hits.
- **Govern changes.** Editing a prompt, model or parameter turns an LLM step back into a draft.
  Preview drafts on a sample; full runs and exports refuse drafts until someone approves them.
  Approvals (name, time, note, signature) live in `pipeline.yaml`.
- **Enforce policies before anything is sent.** Mask or block emails, phone numbers and card
  numbers; cap spend per run; allow only certain models; limit rows per step; add your own.
- **Trace any column back to its source.** Click a column to see the columns, expressions and
  prompts that produced it, across SQL, joins, CTEs, aggregates and LLM steps.
- **Prove what happened.** Every run produces an audit report (HTML and JSON) with hashes of
  the pipeline and every dataset, step definitions, approvals, policy results, LLM totals and
  sample calls.
- **Run the same thing anywhere.** `npx rowtrace run` executes a project exported from the
  browser with the same engine and produces the same outputs, so pipelines move from
  exploration to CI unchanged.

## Quick start

### In the browser

1. Open [the app](https://arif-js.github.io/rowtrace/) and choose **Open demo project**.
2. Explore the canvas, the call log and the audit report from **Run history**.
3. To call a model: **Settings** → add your API key (it stays in this browser).
4. Edit the `classify` prompt. The step becomes a draft. **Preview on 25 rows**, check the
   results, then **Approve**. **Run all**: only rows that changed are sent.
5. **Export** → _Project zip_ to take the project with you.

### On the command line

```bash
unzip support-ticket-triage.zip -d triage && cd triage
npx rowtrace validate        # checks the spec and column references
npx rowtrace plan            # what is stale, why, and what it will cost
export ANTHROPIC_API_KEY=... # only needed for rows that are not cached
npx rowtrace run             # same outputs and audit report as the browser
```

See [CLI](docs/cli.md) for every command, and an example GitHub Actions workflow.

## Self-hosting in three commands

```bash
git clone https://github.com/arif-js/rowtrace && cd rowtrace
pnpm install
pnpm build   # static site in packages/web/dist
```

Serve `packages/web/dist` from any static file server, an internal network share or behind a
VPN. It needs no backend, database or outbound access of its own. See
[self-hosting](docs/self-hosting.md) for local models and air-gapped setups.

## Security notes

- API keys are kept in your browser's localStorage, or in memory only if you pick _Session
  only_. They are sent only to the provider you selected, never written into project files,
  exports, the call log or audit reports.
- Browser calls to model providers go straight from the page to the provider. Anyone who can run
  scripts in that page (for example a malicious extension) could read the key; use keys with
  spending limits.
- PII masking is pattern based. It catches common formats of emails, phone numbers and card
  numbers, not names or addresses. Treat it as a safety net, not a guarantee.
- Approvals are records in `pipeline.yaml`, not access control. Use pull requests for a real
  review gate.

More in [security model](docs/security.md) and [SECURITY.md](SECURITY.md).

## Documentation

- [Getting started](docs/getting-started.md)
- [Pipeline spec reference](docs/spec.md)
- [LLM steps and caching](docs/llm-steps.md)
- [Policies](docs/policies.md)
- [Approvals](docs/approvals.md)
- [Lineage](docs/lineage.md)
- [CLI](docs/cli.md)
- [Self-hosting](docs/self-hosting.md)
- [Plugins](docs/plugins.md)
- [Security model](docs/security.md)
- [Design decisions](docs/decisions.md)

## Packages

| Package                           |                                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [`rowtrace`](packages/cli)        | the CLI (`npx rowtrace`)                                                                                |
| [`@rowtrace/core`](packages/core) | spec, planner, engine interface, steps, providers, policies, approvals, lineage, audit; pure TypeScript |
| [`@rowtrace/web`](packages/web)   | the browser app (DuckDB WASM in a Web Worker, OPFS storage)                                             |

## Milestones

- [x] M0: Foundation (monorepo, CI, pipeline spec, DAG, hashing, planner, Engine interface)
- [x] M1: Pipeline MVP (web: import, canvas, SQL and transform steps, data preview, OPFS projects)
- [x] M2: Lineage (column lineage through SQL, transforms, CTEs, joins, unions; lineage graph in the web app)
- [x] M3: LLM steps (providers, structured output, row cache, retries, preview, call log)
- [x] M4: Governance (PII masking, budgets, model allowlist, row limits, custom policies, approvals, audit reports)
- [x] M5: CLI (validate, plan, run, approve, report; same engine and outputs as the web app)
- [x] M6: Launch polish (demo project, docs, plugin loading, smoke tests)

## Roadmap

Not in v1, and the plugin API is designed so each can be added later:

- Python steps
- Scheduling
- Database connectors and remote sources
- Accounts, sharing and realtime collaboration
- Server-side storage

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports and pull requests are welcome.

## License

[Apache 2.0](LICENSE)
