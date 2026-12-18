# pipeline.yaml reference

A pipeline is one YAML file. The web app and the CLI read and write the same format; the web
app writes keys in a stable order so diffs stay small.

```yaml
version: 1
name: support-ticket-triage
description: optional text
datasets:
  tickets_raw:
    source: file
    path: data/tickets.csv
    format: csv # csv | parquet | json; detected from the extension when omitted
    options: { delim: ';' } # optional reader options passed to DuckDB
steps:
  - id: clean
    type: sql
    inputs: [tickets_raw]
    output: tickets_clean
    sql: |
      SELECT id, subject, body FROM tickets_raw WHERE length(body) > 10
policies:
  pii: { mode: mask }
settings:
  preview_sample_size: 25
```

## Top level

| Key                            |                                                                                           |
| ------------------------------ | ----------------------------------------------------------------------------------------- |
| `version`                      | spec version, currently `1`. Older versions are migrated on load; newer ones are refused. |
| `name`                         | project name                                                                              |
| `description`                  | optional                                                                                  |
| `datasets`                     | input files, by name                                                                      |
| `steps`                        | list of steps                                                                             |
| `policies`                     | see [policies](policies.md)                                                               |
| `settings.preview_sample_size` | rows used by previews (default 25)                                                        |

Names of datasets, step ids and outputs start with a letter or underscore and contain letters,
digits and underscores. Names starting with `_rowtrace` are reserved.

## Datasets

Each dataset becomes a table with the dataset's name. File paths are relative to
`pipeline.yaml`. The content of the file is hashed, so changing the file (not just its name or
date) makes dependent steps stale.

## Steps

Every step has `id`, `type`, optional `description`, `inputs` (dataset names) and, except export
steps, `output` (the name of the dataset it produces). Steps reference datasets by name, so an
output can be the input of later steps and the whole pipeline forms a graph. Cycles, missing
inputs and two steps writing the same output are errors.

### `sql`

```yaml
- id: by_region
  type: sql
  inputs: [orders, customers]
  output: revenue_by_region
  sql: |
    SELECT c.region, sum(o.amount) AS revenue
    FROM orders o JOIN customers c ON o.customer_id = c.id
    GROUP BY c.region
```

DuckDB SQL. Only a single `SELECT` (or `WITH ... SELECT`) is allowed; statements that change data
or settings are rejected. Reference inputs by dataset name.

### `transform`

Point-and-click operations, compiled to SQL (the editor shows the generated SQL read only).
Applied top to bottom:

```yaml
- id: shaped
  type: transform
  inputs: [orders]
  output: orders_shaped
  ops:
    - filter: "status = 'paid'"
    - select: [order_id, customer_id, amount]
    - drop: [internal_note]
    - rename: { amount: total }
    - formula: { gross: total * 1.2 }
    - join: customers # another dataset
      on: { customer_id: id } # or [shared_key]
      how: left # inner | left | right | full
      columns: [name, region] # optional; default all
    - group_by: [region]
      aggregate:
        orders: { count: '*' }
        revenue: { sum: gross } # count, sum, avg, min, max, count_distinct, median, any_value, string_agg
    - sort: [-revenue, region] # "-" for descending
    - limit: 100
    - dedupe: true # or a list of key columns
```

A dataset used in `join` must also be listed in `inputs` (the web editor adds it for you).

### `llm`

```yaml
- id: classify
  type: llm
  inputs: [tickets_clean]
  output: tickets_tagged
  row_key: id # stable id column; default is a hash of the row
  provider: anthropic # anthropic | openai | openai-compatible | a plugin provider
  model: claude-haiku-4-5
  params: { temperature: 0, max_tokens: 200 }
  system: optional system prompt
  prompt: |
    Classify this support ticket.
    Subject: {{subject}}
    Body: {{body}}
  output_schema: # optional; without it the text goes into output_column
    type: object
    properties:
      category: { type: string, enum: [billing, bug, shipping, account, other] }
      urgency: { type: integer, minimum: 1, maximum: 5 }
    required: [category, urgency]
  output_column: llm_output # used when there is no output_schema
  batch_size: 10
  concurrency: 4
  sample_size: 25 # rows for previews of this step
  approval: # written by "Approve" / "rowtrace approve"
    status: approved
    by: Ada Lovelace
    at: '2026-12-01T09:00:00Z'
    note: checked 25 preview rows
    signature: sha256:...
```

The output has every input column plus one column per `output_schema` property (or
`output_column`) and `<step id>_status` (`ok`, `invalid_json`, `policy_blocked` or `error`). See
[LLM steps](llm-steps.md) and [approvals](approvals.md).

### `export`

```yaml
- id: export_tagged
  type: export
  inputs: [tickets_tagged]
  format: csv # csv | parquet | json
  path: tickets_tagged.csv # default <input>.<format>
```

In the web app files go to the project's `exports/` folder; the CLI writes to `--out`. Exports
refuse inputs that depend on draft LLM steps.

## Staleness

A step is **stale** when it never ran, its definition changed, an input changed, an upstream step
is stale, its last run failed or its output is missing. Descriptions, canvas positions and
approvals do not count as changes. LLM steps that are drafts are **blocked** in full runs.
`rowtrace plan` and the canvas badges show the reason.

## Version migrations

`version` is checked on load. When the format changes, a migration upgrades older files in
memory and the next save writes the new version; files newer than the running rowtrace are
refused with a clear message.
