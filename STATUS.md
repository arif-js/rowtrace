# STATUS: rowtrace

> Working state for agents. Read at the start of every session, update before you finish (session protocol: `../../../../AGENTS.md`). Lifecycle and deployment facts (track, live URL, host, published version) live in `../../../STATUS.md`, row **rowtrace**. Durable rules live in `AGENTS.md`.

_Last updated: 2026-12-18 by Claude (Claude Code)_

## Snapshot

| Field         | Value                                     |
| :------------ | :---------------------------------------- |
| Stage         | Live (Pre-release)                        |
| Version       | 0.1.0 (source: `packages/*/package.json`) |
| Branch        | main                                      |
| Lifecycle row | `../../../STATUS.md` → rowtrace           |

## Current focus

- None set yet. Take it from Arif's request and record it here.

## In progress

- None recorded.

## Waiting on Arif

- [!] Review the open Dependabot PRs (#6–#10). Tailwind 4 and vitest 5 are major upgrades and
  will likely need code changes.
- [!] `@rowtrace/core` is not on npm (only `rowtrace@0.1.0`, the bundled build). Decide whether to
  publish the scoped package. `AGENTS.md` §1 still says the CLI is not on npm.

## Next up

- [ ] Optional: custom domain `rowtrace.arifcodes.com` (ask first).

## Known issues

- Unreleased CLI change: pipeline SQL is sandboxed to the project folder. Pipelines reading files
  elsewhere need `ROWTRACE_ALLOWED_DIRS` (in CHANGELOG under Unreleased).

## Session log

### 2026-12-18 · Claude (Claude Code) · Merge M6 work into main

- Changed: ported the M6 work from branch `ccr-3171e522-04lud7` onto `main`: CLI plugins
  (`--plugins`, `ROWTRACE_PLUGINS`), the CLI DuckDB sandbox (`ROWTRACE_ALLOWED_DIRS`), the web
  plugin hook, transform joins adding their inputs, new docs (getting started, spec, LLM steps,
  policies, lineage, plugins, security), the demo README, and additions to CONTRIBUTING, SECURITY,
  approvals, self-hosting, decisions (22, 23), README and CHANGELOG. Kept main's UI, demo project,
  smoke tests and README layout. Dropped the old-UI demo GIF and screenshot. Prettier-formatted
  `AGENTS.md` and `STATUS.md` (this fixes the `format:check` failure on main's last CI run).
- Verified: lint, format:check, build, typecheck, tests (core 60, cli 40, web 3) and the
  Playwright smoke tests (4) pass; the demo runs through the sandboxed CLI with no key (0 calls).
- Follow ups: the items under Waiting on Arif.

### 2026-12-13 · Claude (Cowork) · Agent setup

- Changed: created this `STATUS.md` from git history and `Web & Others/STATUS.md`; other agent files touched: CLAUDE.md, GEMINI.md.
- Verified: not run (documentation only, no code changed).
- Follow ups: the open items above.
- Recent commits at setup time:
  - `2026-12-05 ae039c5 feat: initial release (v0.1.0)`

## Earlier history

- None yet.
