# @rowtrace/core

The engine behind [rowtrace](https://github.com/arif-js/rowtrace): local-first data pipelines with
governed LLM steps. Every call is logged, every prompt is versioned, and every change is approved
before it reaches final results.

This package is environment-neutral TypeScript (no Node or browser APIs). The rowtrace web app
runs it on DuckDB WASM and the [`rowtrace` CLI](https://www.npmjs.com/package/rowtrace) on DuckDB
for Node. Most users want one of those; use this package to embed rowtrace or write plugins.

It contains:

- the `pipeline.yaml` spec: schema, migrations, validation and stable serialization
- the step graph (DAG), content hashing and the planner (what is stale, and why)
- built-in step types (`sql`, `transform`, `llm`, `export`) and the `Engine` interface they run on
- LLM providers (Anthropic, OpenAI, OpenAI-compatible) with structured output, retries and a row cache
- policies (PII masking, model allowlist, budget, row limits), approvals and signatures
- column lineage and HTML/JSON audit reports
- a plugin registry for custom step types, sources, providers and policies

## Install

```bash
npm install @rowtrace/core
```

ESM only; Node 20+ or any modern browser/bundler.

## Example

```ts
import { createDefaultRegistry, validatePipeline, parseYamlDocument } from '@rowtrace/core';

const registry = createDefaultRegistry();
const result = validatePipeline(
  parseYamlDocument(`
version: 1
name: demo
datasets:
  tickets: { source: file, path: data/tickets.csv }
steps:
  - id: clean
    type: sql
    inputs: [tickets]
    output: tickets_clean
    sql: SELECT * FROM tickets WHERE body IS NOT NULL
`),
  registry,
);

if (!result.ok || !result.pipeline) console.error(result.errors);
else console.log(result.pipeline.steps.map((s) => s.id)); // ['clean']
```

Running a pipeline needs an `Engine` implementation (a SQL backend). See the CLI's DuckDB engine
(`packages/cli/src/engine.ts`) and the web app's DuckDB WASM engine
(`packages/web/src/worker/engine.ts`) in the repository for complete examples.

`z` (zod) is re-exported so plugins define config schemas with the same zod instance as core.

## Documentation

- [Project README](https://github.com/arif-js/rowtrace#readme)
- [Approvals](https://github.com/arif-js/rowtrace/blob/main/docs/approvals.md)
- [Design decisions](https://github.com/arif-js/rowtrace/blob/main/docs/decisions.md)

## License

Apache-2.0. See [LICENSE](./LICENSE).
