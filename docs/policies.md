# Policies

Policies are checked **before any LLM call is made**, before **every** call, and once more when
a run finishes. Each check decides `allow`, `transform` (rewrite the prompt, e.g. masking) or
`block`. Every decision is shown in the Policies tab, logged in the run record and included in
the audit report.

```yaml
policies:
  models_allowed: [claude-haiku-4-5, claude-sonnet-4-6]
  pii:
    mode: mask # mask | block | off
    detect: [email, phone, credit_card]
  budget_usd_per_run: 5
  max_rows_per_llm_step: 50000
```

## `models_allowed`

LLM steps using any other model are blocked before the run starts, and the final check rejects a
run whose calls used a model outside the list.

## `pii`

Detects email addresses, phone numbers and credit card numbers (validated with the Luhn
checksum) in the rendered prompt.

- `mask` replaces each value with a stable token before sending: `[EMAIL_1]`, `[PHONE_1]`,
  `[CARD_1]`. The same value gets the same token within one prompt. The number of masked values
  is logged per call and in the audit report.
- `block` does not send rows that contain PII; they get `<step>_status = policy_blocked`.
- `off` sends prompts unchanged.

The call log only ever contains the prompt as sent. For blocked rows the logged prompt is masked
whatever the mode, so a blocked row never puts personal data into the log.

Detection is pattern based. It finds common formats, not names, street addresses or identifiers
in free text. Use it as a safety net and keep sensitive columns out of prompts.

## `budget_usd_per_run`

Before each LLM step, the estimated cost (an upper bound: rendered prompt size plus `max_tokens`
for every uncached row) is added to what the run has already spent. Over budget: the run stops
before sending anything for that step. During the step, calls stop once actual spend reaches the
budget. Calls to models with unknown prices are counted and reported but cannot be priced.

## `max_rows_per_llm_step`

Blocks an LLM step whose input has more rows than allowed, before any call. Previews are limited
to the sample size anyway.

## What a block does

| Where                                                 | Effect                                                                      |
| ----------------------------------------------------- | --------------------------------------------------------------------------- |
| before a step                                         | the run stops with status `blocked` and the reason (exit code 2 in the CLI) |
| before a call, row scope (PII block, custom policies) | the row is skipped and logged as `policy_blocked`                           |
| before a call, run scope (budget)                     | the run stops with status `blocked`                                         |
| final check                                           | the run is marked `failed`                                                  |

## Custom policies

Policies are plugins: anything registered with `registerPolicy` can be configured under
`policies:` with its id. See [plugins](plugins.md) for a complete keyword-blocking policy.
Unknown policy ids are validation errors, so a misspelled policy never silently does nothing.
