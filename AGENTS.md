# AGENTS.md: rowtrace

<!-- agent-protocol:start -->

> **Agent protocol (Apps for All).** Before any change, read in order: `../../../../AGENTS.md` (portfolio rules and session protocol), `../../../AGENTS.md` and `../../../STATUS.md` (lifecycle row: **rowtrace**), this file, then `STATUS.md` in this folder (working state). Before you finish: run the checks in this file, add a session log entry to `STATUS.md`, and update the workspace `STATUS.md` row if a version, track, deploy or publish fact changed.

<!-- agent-protocol:end -->

This is the single source of agent instructions for every tool. `CLAUDE.md` and `GEMINI.md` only point here. Edit this file, never those.

## 1. What this is

rowtrace runs local first data pipelines in the browser with governed LLM steps: every call is logged, every prompt is versioned, and every prompt change is approved before it reaches final results. The same `pipeline.yaml` runs in the browser and in the CLI. Apache-2.0. Web app on GitHub Pages (https://arif-js.github.io/rowtrace/), CLI on npm as `rowtrace`. Stage: Live (Pre-release, 0.1.0). pnpm monorepo, Node 20+, pnpm 10.

## 2. Source of truth docs

- `docs/decisions.md`: design decisions. Wins on conflict.
- `docs/approvals.md`, `docs/cli.md`, `docs/self-hosting.md`: feature docs.
- `CONTRIBUTING.md`: setup, pull request checklist, how to regenerate the demo.
- `CHANGELOG.md`: user visible changes per version.

## 3. Commands

```
corepack enable
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

Web app and CLI:

```
pnpm --filter @rowtrace/web dev
pnpm --filter rowtrace build
node packages/cli/dist/bin.js --help
```

Browser end to end tests:

```
pnpm --filter @rowtrace/web e2e
```

## 4. Architecture map

- `packages/core/src/`: engine, planner, graph, steps, llm, policy (PII masking, model allowlist, budgets), approval, audit, lineage, hash, spec (pipeline format and migrations), plugins.
- `packages/web/src/`: React app (app, canvas, panels, storage using OPFS with IndexedDB fallback).
- `packages/cli/src/`: CLI (`bin.ts`, `commands/`, `engine.ts`, `node-fs.ts`).
- `examples/support-tickets/`: the 500 ticket demo project shipped with the web app.

## 5. Non negotiable rules

- Local first: no rowtrace server. Data, call logs and run history stay in the browser or local files.
- API keys are never written to projects, exports, logs or audit reports.
- Governance runs before every LLM call (masking, allowlist, budget, row limits). Draft prompts run only as previews until approved by a named person.
- The pipeline format is versioned. Any format change needs a migration in `packages/core/src/spec` and a CHANGELOG entry.

## 6. Conventions

- ESLint and Prettier (`pnpm lint`, `pnpm format:check`). TypeScript strict.
- Regenerate the demo the way `CONTRIBUTING.md` describes when the format or demo output changes.

## 7. Release, deploy and store sync

- The web app deploys to GitHub Pages on push to `main` (`.github/workflows/deploy.yml`). Ask Arif before pushing.
- npm publishing of `rowtrace` and `@rowtrace/core` runs from `.github/workflows/publish.yml` on a `v*` tag. Do not push tags unless Arif asks.
- After a deploy or publish, update the `rowtrace` rows in `Web & Others/STATUS.md`.

## 8. Known gaps and hazards

- 0.x: expect breaking changes between minor versions; always migrate older pipeline files instead of rejecting them.
- `packages/web/test-results/` is Playwright output, not source.

## 9. Definition of done

- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm build` pass. Run `e2e` when the web UI changed.
- CHANGELOG updated for user visible changes.
- `STATUS.md` has a session log entry.
