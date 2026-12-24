# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/) (pre-1.0: minor versions may contain breaking changes).

## [Unreleased]

## [0.2.0]

### Added

- CLI plugins: load step types, providers, policies and sources with `--plugins` or
  `ROWTRACE_PLUGINS`. Plugins are never loaded from a project folder.
- Web plugin hook (`packages/web/src/plugins.ts`) for self-hosted builds.
- Docs: getting started, pipeline spec, LLM steps, policies, lineage, plugins and the security
  model; a README for the demo project.

### Changed

- **Security:** the CLI runs pipeline SQL in a DuckDB sandbox. SQL can only read files in the
  project folder and in `ROWTRACE_ALLOWED_DIRS`, has no network access and cannot change DuckDB
  settings. Pipelines that read files outside the project folder need `ROWTRACE_ALLOWED_DIRS`.
- Transform steps add datasets used in joins to the step's inputs automatically.

## [0.1.0]

First public release.

- Web app: local-first projects in the browser (OPFS, IndexedDB fallback), CSV/Parquet/JSON
  import, pipeline canvas, SQL and transform steps, data preview, bundled demo project.
- Column lineage through SQL (CTEs, joins, unions) and transforms, with a lineage graph.
- LLM steps for Anthropic, OpenAI and OpenAI-compatible endpoints: structured output, row cache,
  retries, previews on a sample and a full call log.
- Governance: PII masking or blocking, model allowlist, per-run budget, row limits, custom
  policies, signed approvals and HTML/JSON audit reports.
- CLI (`rowtrace`): `validate`, `plan`, `run`, `approve`, `report`, running the same engine on
  DuckDB for Node.
- The production web build ships a Content Security Policy.
