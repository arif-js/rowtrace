# Design decisions

Short notes on choices made where the spec left room. Newest last.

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
5. **Approval signature covers `system` and `output_column` too**, in addition to the spec's
   prompt, model, provider, params, output_schema and row_key, because both change what is sent
   or produced. Fields that are absent are not part of the hash, so a step without them has
   exactly the signature the spec describes.
6. **Run state lives in plain files** (`state.json`, `calls.jsonl`, `runs.jsonl`, `cache.jsonl`,
   `approvals/`) behind a `FileAdapter`. The web app stores them in OPFS (IndexedDB fallback); the
   CLI in `.rowtrace/`. The same `FileProjectStore` code runs in both.
