# rowtrace

Local first data pipelines in your browser, with governed LLM steps: every call logged, every
prompt versioned, every change approved before it reaches final results.

> Work in progress. See the milestone checklist below.

## Milestones

- [x] M0: Foundation (monorepo, CI, pipeline spec, DAG, hashing, planner, Engine interface)
- [x] M1: Pipeline MVP (web: import, canvas, SQL and transform steps, data preview, OPFS projects)
- [x] M2: Lineage (column lineage through SQL, transforms, CTEs, joins, unions; lineage graph in the web app)
- [x] M3: LLM steps (providers, structured output, row cache, retries, preview, call log)
- [x] M4: Governance (PII masking, budgets, model allowlist, row limits, custom policies, approvals, audit reports)
- [x] M5: CLI (validate, plan, run, approve, report; same engine and outputs as the web app)
- [ ] M6: Launch polish

## License

Apache 2.0
