# LLM steps and caching

An LLM step sends one request per input row and adds the answer as new columns.

## Templates

`{{column}}` inserts the value of a column of the step's input. Unknown placeholders are errors:
the editor underlines them, `rowtrace validate` checks them against the real input columns, and
a run refuses to start. Values are inserted as text; `null` becomes an empty string; objects are
inserted as JSON.

## Structured output

With `output_schema` (a JSON Schema object), rowtrace asks the provider for JSON using its native
feature (Anthropic: `output_config.format` with a JSON schema; OpenAI: `response_format` with a
JSON schema; OpenAI-compatible servers: JSON mode plus the schema in the prompt). Every answer is
parsed and validated against the schema. If it is not valid, the row is retried **once**; if it
fails again the row gets `<step>_status = invalid_json`, empty output columns, and the call log
keeps the raw response and the reason.

## Providers

| `provider`          | Endpoint                                                                 | Key                            |
| ------------------- | ------------------------------------------------------------------------ | ------------------------------ |
| `anthropic`         | `https://api.anthropic.com/v1/messages`                                  | Settings / `ANTHROPIC_API_KEY` |
| `openai`            | `https://api.openai.com/v1/chat/completions`                             | Settings / `OPENAI_API_KEY`    |
| `openai-compatible` | any server with `/chat/completions`, default `http://localhost:11434/v1` | optional                       |

Browser requests go directly from the page to the provider. Anthropic requires the
`anthropic-dangerous-direct-browser-access: true` header for that, which rowtrace sends. Base
URLs can be changed in Settings (web) or with environment variables (CLI), e.g. to route through
your own gateway. Other providers can be added as [plugins](plugins.md).

Sampling parameters (`temperature`, `top_p`) are passed through where the provider accepts them.
The current Anthropic API version does not accept them, so rowtrace leaves them out for it
unless an older API version is configured in Settings.

## Batching, concurrency and retries

Rows are processed in batches (`batch_size`, default 10) with up to `concurrency` requests in
flight (default 4). Rate limits (429), timeouts and server errors are retried up to four times
with exponential backoff and jitter, honouring `Retry-After`. Other errors fail the row and are
logged. A run can be cancelled at any time.

## The row cache

Each answered row is cached under `sha256(row hash | step signature)`:

- the **row hash** covers only the columns the prompt uses (and `row_key` if set), so unrelated
  column changes do not trigger new calls;
- the **step signature** covers prompt, system prompt, model, provider, params, output schema,
  output column and row key.

Re-running a step only sends rows whose hash or signature changed. Editing the prompt changes
the signature, so every row is sent again. Only successful answers are cached; failed rows are
retried on the next run. Cached rows are logged with status `cached` and no cost.

The cache lives in the project (`.rowtrace/cache.jsonl`) and is part of a project export when
the call log is included, which is what lets `rowtrace run` reproduce browser results without
calling the model again.

## Preview

**Preview** (web) or `rowtrace run --step <id> --preview` (CLI) runs a step on a sample
(`sample_size`, the pipeline's `preview_sample_size`, or 25 rows). Drafts can be previewed.
Preview results go to a separate preview table that no step reads and exports refuse, and calls
are logged with `mode: preview`. Previewed rows are cached under the same signature, so after
approval the full run only calls the remaining rows.

## Cost

Cost is computed from token usage and the price table in
[`packages/core/src/llm/models.ts`](../packages/core/src/llm/models.ts) (USD per million tokens;
edit it when prices change). Models not in the table show cost as **unknown**, never zero.
Before a run, the estimate uses the rendered prompt length of a sample (about four characters
per token) plus `max_tokens` per row, minus rows already cached; it is an upper bound.

## The call log

Every call is logged, including failures, blocked rows and cache hits. Columns: `run_id`,
`step_id`, `step_signature`, `row_key`, `row_hash`, `provider`, `model`, `params_json`,
`prompt_text` (exactly as sent, after masking), `pii_masked_count`, `response_text`,
`parsed_json`, `status` (`ok`, `cached`, `invalid_json`, `policy_blocked`, `error`),
`error_message`, `input_tokens`, `output_tokens`, `cost_usd`, `latency_ms`, `started_at`.

The log is stored as `.rowtrace/calls.jsonl` (run history in `runs.jsonl`). API keys are never
part of it.
