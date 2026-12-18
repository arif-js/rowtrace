# Design decisions

Short notes on non-obvious design choices and the reasons for them. Newest last.

1. **Pure TypeScript SHA-256 in core.** Hashing must be synchronous and identical in the
   browser and Node without depending on Node's `crypto` or async Web Crypto, so core ships a
   small SHA-256 implementation (`packages/core/src/util/sha256.ts`) tested against known vectors.
2. **Datasets are implicit source steps.** Entries under `datasets:` become graph nodes with the
   id `@<name>`. This keeps one planner and one runner for files and steps, and lets plugin
   source types be added later.
3. **Physical table name = dataset name.** SQL steps reference datasets by name with no
   rewriting. Internal tables are prefixed `_rowtrace_` and that prefix is reserved.
4. **Step hash excludes `description`, `ui` and `approval`.** Approving or renaming a label never
   triggers a rerun.
5. **Approval signature covers `system` and `output_column` too**, in addition to `prompt`,
   `model`, `provider`, `params`, `output_schema` and `row_key`, because both change what is sent
   or produced. Fields that are absent are not part of the hash, so a step without them is
   signed over the other fields only.
6. **Run state lives in plain files** (`state.json`, `calls.jsonl`, `runs.jsonl`, `cache.jsonl`,
   `approvals/`) behind a `FileAdapter`. The web app stores them in OPFS (IndexedDB fallback); the
   CLI in `.rowtrace/`. The same `FileProjectStore` code runs in both.
7. **DuckDB extensions are self-hosted at build time.** DuckDB WASM loads `json` and `parquet`
   as extensions. `pnpm build` downloads them into the static output
   (`duckdb-extensions/<version>/`) so a deployed copy needs no third party at runtime. If the
   download fails the app falls back to DuckDB's default extension repository; if that is
   unreachable too, CSV still works and the app says which features are unavailable. Automatic
   extension loading is switched off after startup because a failed automatic load can leave the
   database unusable.
8. **The API key is checked lazily.** A missing key fails at the first row that actually needs a
   call, not before the run. Fully cached runs (such as the demo project) therefore work without
   any key.
9. **Preview results are cached like full results.** A preview on 25 rows writes those rows to the
   row cache under the step signature. After approval the signature is unchanged, so the full run
   only calls rows that were not previewed. Preview outputs themselves live in
   `_rowtrace_preview_<output>` tables that no step reads and exports refuse.
10. **The demo project is bundled into the app** through a small Vite plugin that inlines
    `examples/support-tickets` (including its pre-run call log and cache) as a lazily loaded
    module, so the hosted copy needs no fetches beyond its own static files.
11. **Policy stops mark the run `blocked`.** When a policy stops a run (before an LLM step or
    mid run, e.g. the budget), the run status is `blocked` with the reason, not `failed`. `failed`
    is kept for errors and for final checks that reject a finished run.
12. **Blocked rows are logged with PII masked.** A row a policy blocks is never sent, but its
    prompt is still logged so reviewers can see why. That logged prompt always has emails, phone
    numbers and card numbers masked, whatever the `pii` setting, so a block never writes personal
    data into the call log.
13. **`z` is re-exported from `@rowtrace/core`.** Plugins define config schemas with the same zod
    instance core uses, so there is no version mismatch between a plugin and the registry.
14. **The CLI keeps results in `.rowtrace/tables.duckdb`.** A persistent DuckDB file means a second
    `rowtrace run` finds fresh steps fresh instead of recomputing everything. Deleting it is always
    safe: steps become stale and LLM rows come back from the row cache.
15. **`rowtrace approve` edits pipeline.yaml in place** through the YAML document model, so
    comments and formatting survive. The new file is parsed and the approval verified before it is
    written.
16. **`<step>_status` reports the row outcome.** A row answered from the cache has status `ok` in
    the output table (the call log still records `cached`), so a rerun from cache produces
    byte-identical outputs.
17. **`rowtrace validate` checks columns against the data** by default, using zero-row queries.
    This is how unknown `{{placeholders}}` are caught before a run; `--no-data` skips it.
18. **Standalone CLI package.** If the `@rowtrace` npm scope is not available, the publish
    workflow bundles core into the `rowtrace` package with esbuild
    (`ROWTRACE_PUBLISH_CORE=false`).
19. **The bundled demo is generated, not hand-written.** `examples/support-tickets` (500 synthetic
    tickets, an approved classification pipeline) is produced by
    `examples/support-tickets/generate.mjs`, which runs the real engine against a deterministic
    mock provider. That is why the demo ships a complete `.rowtrace/cache.jsonl` and opens with a
    finished run and no API key. Its parquet table snapshots (`tables/*.parquet`) let the browser
    restore outputs instantly; `tables.duckdb` (the CLI's persistent file) is ignored. The demo's
    `.rowtrace/` is committed on purpose, with a local `.gitignore` that keeps only the machine
    specific `tables.duckdb` and reports out.
20. **Licensing ships with the packages.** Both published packages carry the canonical Apache-2.0
    `LICENSE`, and a root `NOTICE` attributes the redistributed DuckDB (WASM and Node) binaries.
    `ROWTRACE_VERSION` is a constant in core, guarded by a test that fails if it drifts from the
    `package.json` versions the release is tagged with.
21. **The production web build ships a Content Security Policy** (a `<meta>` tag injected by
    `vite.config.ts`). Keys live in `localStorage`, so the policy's job is to stop injected script
    from running: only same-origin scripts, plus `wasm-unsafe-eval` for DuckDB. `connect-src`
    allows any `https:` origin and localhost because the OpenAI-compatible provider can point at
    any endpoint. The e2e suite fails on any CSP violation, so the policy can't silently break
    the app.
22. **The CLI runs pipeline SQL in a DuckDB sandbox.** Projects are shared, so their SQL is
    untrusted. External access is off, readable directories are limited to the project folder
    plus `ROWTRACE_ALLOWED_DIRS`, and the configuration is locked. This is simpler and stricter
    than trying to vet SQL for file functions.
23. **Plugins load only when named.** The CLI loads modules given with `--plugins` or
    `ROWTRACE_PLUGINS`; the web app only plugins compiled into its build. A project file can never
    cause code to be loaded, so opening someone else's project is safe.
