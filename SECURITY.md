# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub:
**Security → Report a vulnerability** on
[github.com/arif-js/rowtrace](https://github.com/arif-js/rowtrace/security/advisories/new).
Do not open a public issue.

Include what you found, how to reproduce it and the impact you expect. You will get an answer
as soon as possible; fixes are released with an advisory that credits you unless you prefer
otherwise.

Especially relevant reports:

- API keys reaching project files, exports, logs, reports or any host other than the selected
  provider
- data leaving the browser other than prompts to the selected provider
- pipeline SQL escaping the CLI sandbox (reading files outside the project, network access)
- plugins or code loaded without being named explicitly
- script injection through project files, data or audit reports

## Supported versions

Fixes go into the latest release. The hosted app at arif-js.github.io/rowtrace always runs the
latest `main`.

## Scope and limits

See [docs/security.md](docs/security.md) for the security model, including known limits such as
keys being readable by scripts running in the page and pattern-based PII detection.
