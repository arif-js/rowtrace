# Security model

rowtrace has no server. The hosted site is static files on GitHub Pages; everything else
happens in your browser or on the machine running the CLI.

## What leaves your machine

Only the prompts LLM steps send, to the provider configured on each step, with your key. Nothing
else: no telemetry, analytics, error reporting or update checks. The landing page smoke test
asserts that the app makes no third-party requests.

In the web app, DuckDB's `json` and `parquet` extensions are served from the site itself; only a
build made without network access falls back to DuckDB's public extension repository (see
[self-hosting](self-hosting.md)).

## API keys

- **Web app:** stored in `localStorage` for that site, or in memory only (_Session only_), per
  provider. Never written to project files, OPFS, exports, the call log or audit reports.
  Clearing site data removes them.
- **CLI:** read from environment variables (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`,
  `ROWTRACE_OPENAI_COMPATIBLE_API_KEY`) and never written anywhere.
- Calls go directly from the browser to the provider. For Anthropic this uses the
  `anthropic-dangerous-direct-browser-access` header, which exists because a key in a browser
  page can be read by anything that runs script in that page: a malicious extension, or a
  compromised build of the site. Use keys with spending limits, scoped to a project, and revoke
  them if in doubt. Self-host if you do not want to trust the hosted build.
- Tests check that keys never appear in logs, exports or reports.

## Project data

Projects live in the browser's Origin Private File System (or IndexedDB). They are readable by
the site's origin only, and are not encrypted at rest: anyone with access to your browser
profile can read them. Project exports contain your data, the call log (prompts as sent and
responses) and the cache. Treat an export like the data itself.

## PII masking

Pattern based (emails, phone numbers, Luhn-valid card numbers). It catches common formats and
misses others, and it does not detect names, addresses or free-text identifiers. It is a safety
net. Keep columns that should never reach a provider out of prompts, and use `pii.mode: block`
for strict cases. The call log only contains prompts as sent; rows blocked by a policy are
logged with masked prompts.

## Approvals

Approvals are signed records in `pipeline.yaml` that tie a reviewer's name to the exact prompt,
model and parameters. They are not authentication: anyone who can edit the file can write one.
Use branch protection and pull request review for a real gate (see [approvals](approvals.md)).

## The CLI sandbox

SQL in a pipeline is untrusted input, since projects are shared. The CLI runs DuckDB with
`enable_external_access=false`, an `allowed_directories` list of the project folder (and
directories in `ROWTRACE_ALLOWED_DIRS`), and `lock_configuration=true`, so SQL cannot read or
write files outside the project, fetch URLs, install extensions or change those settings.
`validate` uses the same sandbox. SQL steps may only be `SELECT`/`WITH` queries.

In the browser, DuckDB runs in WebAssembly in a worker and can only see files you imported.

## Plugins

Plugins are code and run with full access to the process (CLI) or page (web app). They are
never loaded automatically from a project: the CLI loads only modules named with `--plugins` or
`ROWTRACE_PLUGINS`, and the web app only plugins compiled into the build. Review a plugin before
you load it.

## Reporting a vulnerability

See [SECURITY.md](../SECURITY.md).
