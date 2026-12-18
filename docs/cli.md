# CLI

The `rowtrace` CLI runs the same engine as the web app, with DuckDB for Node instead of DuckDB
WASM. A project exported from the web app (`Export → Project zip (with call log and cache)` or
`Project zip (pipeline and data only)`) runs unchanged.

```bash
npx rowtrace validate              # check pipeline.yaml and column references
npx rowtrace plan                  # what is stale, why, and the estimated LLM cost
npx rowtrace run                   # run stale steps
npx rowtrace approve classify --by "Ada Lovelace" --note "checked 25 preview rows"
npx rowtrace report latest         # write the audit report (HTML and JSON)
```

`validate`, `plan`, `run` and `approve` take the pipeline file (or its folder) as an optional
argument, defaulting to `pipeline.yaml` in the current directory. `report` takes a run id and
points at the pipeline with `-p/--pipeline`.

## Commands

### `rowtrace validate [pipeline]`

Checks the YAML against the spec, the step graph (cycles, missing inputs, duplicate outputs), that
SQL steps only read (`SELECT`/`WITH`), and then, by default, column references against the real
data: each SQL and transform output is derived with a zero-row query, and every `{{column}}`
placeholder and `row_key` is checked against the LLM step's actual input columns. Use `--no-data`
for the static checks only. Errors name the step id.

### `rowtrace plan [pipeline]`

Lists every dataset and step as `fresh`, `stale` or `blocked`, with reasons such as
`step definition changed`, `an input changed`, `source data changed`, `draft LLM step: preview it,
then approve it before a full run` or `changed since approval`. For stale LLM steps whose input is
available it shows how many rows will be called (rows already in the cache are free) and the
upper-bound cost. Models without a known price show cost as `unknown`. `--allow-draft` treats
draft LLM steps as runnable, matching `run --allow-draft`.

### `rowtrace run [pipeline]`

| Option              |                                                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--step <id>`       | run one step, after its stale upstream steps                                                                                                          |
| `--allow-draft`     | allow draft LLM steps; the run and its audit report are marked non-production                                                                         |
| `--preview`         | with `--step`: run on a sample; results go to a preview table that nothing reads                                                                      |
| `--sample-size <n>` | rows for `--preview` (default 25, or the pipeline's `settings.preview_sample_size`, or a step's `sample_size`)                                        |
| `--out <dir>`       | where export steps and the audit report are written (default `exports/` next to pipeline.yaml; an explicit path is relative to the current directory) |
| `-q, --quiet`       | only print the summary line                                                                                                                           |

Exit codes: `0` ok, `1` failed (a step errored or a final policy check rejected the run), `2`
blocked (an LLM step is not approved, or a policy stopped the run), `130` cancelled.

### `rowtrace approve <step-id> [pipeline] --by <name> [--note <text>]`

Records `status`, `by`, `at`, `note` and the step's `signature` in pipeline.yaml. The file is
edited in place: comments and layout are kept. Approval is a record, not access control: anyone
who can edit the file can approve. Commit pipeline.yaml and review the change in a pull request
to make approvals a real review gate (see [approvals](approvals.md)).

### `rowtrace report [run-id] [-p <pipeline>] [--out <dir>] [--format ...]`

Writes `audit-<run-id>.html` and `.json` to `.rowtrace/reports/` (or `--out`). `latest` or no
argument picks the most recent run. `--format html|json|both|stdout` (default `both`). Because
`report` takes a run id rather than a pipeline path, point it at the pipeline with
`-p/--pipeline` when you are not in the pipeline's folder.

## Environment variables

| Variable                                                  |                                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------------------ |
| `ANTHROPIC_API_KEY`                                       | key for the `anthropic` provider                                         |
| `OPENAI_API_KEY`                                          | key for the `openai` provider                                            |
| `ROWTRACE_OPENAI_COMPATIBLE_BASE_URL`                     | base URL for `openai-compatible` (default `http://localhost:11434/v1`)   |
| `ROWTRACE_OPENAI_COMPATIBLE_API_KEY`                      | optional key for `openai-compatible`                                     |
| `ROWTRACE_ANTHROPIC_BASE_URL`, `ROWTRACE_OPENAI_BASE_URL` | optional base URL overrides                                              |
| `ROWTRACE_APPROVER`                                       | default `--by` for `approve`                                             |
| `ROWTRACE_PLUGINS`                                        | comma-separated plugin modules, added to `--plugins`                     |
| `ROWTRACE_ALLOWED_DIRS`                                   | extra directories SQL may read (separated by `,` or `:`; `;` on Windows) |

Keys are only read from the environment. They are never written to `.rowtrace/`, exports, the
call log or audit reports.

## Plugins

Every command accepts `--plugins <modules...>` (or `ROWTRACE_PLUGINS`). Plugins are never loaded
automatically from a project. See [plugins](plugins.md).

## File access

SQL runs in a sandbox: it can read files in the project folder and in `ROWTRACE_ALLOWED_DIRS`,
and nothing else (no other paths, URLs or extension installs). See [security](security.md).

## The `.rowtrace/` folder

Created next to pipeline.yaml. It holds run state (`state.json`), the call log (`calls.jsonl`),
run history (`runs.jsonl`), the row cache (`cache.jsonl`), approval snapshots used for diffs
(`approvals/`), reports, and `tables.duckdb` with computed results so fresh steps stay fresh
between invocations. It contains a `.gitignore` with `*`, so none of it is committed unless you
change that. Committing `cache.jsonl` and `calls.jsonl` is reasonable when you want reruns
elsewhere to reuse past answers; they contain prompts (after masking) and responses.

## Reproducing a run from the web app

Export the project from the web app with the call log included. Unzip it and run
`npx rowtrace run`: rows answered in the browser come from `cache.jsonl`, so the outputs match
and no API key is needed unless something changed.

## Continuous integration

[`examples/rowtrace-ci.yml`](examples/rowtrace-ci.yml) validates, plans and runs a pipeline in
GitHub Actions and uploads the exports and audit report as a build artifact. Because unapproved
LLM steps exit with code 2, a pull request that edits a prompt fails until someone approves the
new version in the same pull request.
