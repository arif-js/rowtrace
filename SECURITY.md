# Security policy

## Supported versions

rowtrace is pre-1.0. Security fixes land on `main` and in the latest published release of
`rowtrace` and `@rowtrace/core` only.

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Report privately through GitHub: open the repository's **Security** tab and choose
**Report a vulnerability** (private vulnerability reporting). Include:

- what is affected (web app, CLI, `@rowtrace/core`) and the version or commit
- steps to reproduce, or a minimal `pipeline.yaml` / project that shows the problem
- the impact you expect (for example: key disclosure, PII reaching a provider unmasked,
  an approval gate being bypassed)

You should get an acknowledgement within 7 days. Once a fix is ready it is released and the
advisory is published with credit, unless you ask not to be named.

## What is in scope

rowtrace's security promises are the ones worth testing:

- **API keys** never leave the browser except to the provider they belong to, and are never
  written to projects, exports, call logs or audit reports (web app); the CLI reads them from the
  environment only.
- **PII policy**: with `pii.mode: mask` or `block`, detected values do not reach the provider.
- **Governance gates**: a draft or changed LLM prompt cannot write final results without an
  approval whose signature matches the step; model allowlists, budgets and row limits are
  enforced before calls are made.
- **CLI sandbox**: pipeline SQL run by the CLI cannot read or write files outside the project
  folder and `ROWTRACE_ALLOWED_DIRS`, reach the network or change DuckDB settings.
- **Plugins** are only loaded when named (`--plugins`, `ROWTRACE_PLUGINS`, or compiled into a
  web build); a project file must never cause code to load.
- **Script injection** in the web app (for example through imported data, pipeline YAML or the
  audit report) that could read keys from storage.

Out of scope: issues that need a malicious browser extension or an already compromised machine,
and the behaviour of third-party LLM providers themselves.

## Notes for users

- In the web app, keys are stored in `localStorage` by default. Choose **session only** in
  Settings to keep them in memory for the current tab instead.
- See [docs/security.md](docs/security.md) for the full security model and its limits.
- PII detection is pattern based (emails, phone numbers, credit card numbers). It is a safety net,
  not a guarantee; review what you send to a provider.
