# rowtrace

Local-first data pipelines with governed LLM steps: every call is logged, every prompt is
versioned, and every change is approved before it reaches final results.

This package is the `rowtrace` command line tool. It runs the same engine as the rowtrace web app,
on DuckDB for Node. A project exported from the web app (`Export → Project zip (with call log and
cache)`) runs unchanged.

```bash
npx rowtrace validate              # schema, graph and column checks (against the real data)
npx rowtrace plan                  # what is stale, why, and the estimated LLM cost
npx rowtrace run                   # run stale steps
npx rowtrace approve classify --by "Ada Lovelace" --note "checked 25 preview rows"
npx rowtrace report latest         # write the audit report (HTML and JSON)
```

Steps whose definition or inputs have not changed are not recomputed, and LLM rows already
answered for the same prompt come from a local row cache, so reruns are cheap and reproducible.

Provider keys are read from the environment only (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`,
`ROWTRACE_OPENAI_COMPATIBLE_*`) and are never written to state, exports, the call log or audit
reports.

## Documentation

- CLI reference: https://github.com/arif-js/rowtrace/blob/main/docs/cli.md
- Approvals: https://github.com/arif-js/rowtrace/blob/main/docs/approvals.md
- Web app: https://arif-js.github.io/rowtrace/

## License

Apache-2.0. See [LICENSE](./LICENSE).
