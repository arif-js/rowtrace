# Example: support ticket triage

500 support tickets are cleaned with SQL, classified by an LLM step (category and urgency as
structured JSON) and summarised per category.

```
data/tickets.csv → clean (sql) → classify (llm, approved) → summary (sql)
```

The policies mask emails and phone numbers before anything is sent, allow only one model, cap
the run at $2 and limit the LLM step to 1,000 rows.

**All data is synthetic.** Tickets, names, email addresses and phone numbers are made up by
`generate.mjs`.

**The bundled results do not come from a model.** The call log, row cache and table snapshots in
`.rowtrace/` and `tables/` were produced by running the real engine against a deterministic
keyword classifier standing in for the model, so the demo opens with a finished run and needs no
API key or spend. They show what the logs and reports look like; they say nothing about model
quality. Change the prompt (or clear the cache) and run with your own key to get real model
output.

Things to try:

- Open it in the web app (_Open demo project_) or run it with the CLI:

  ```bash
  npx rowtrace plan    # every LLM row is answered from the cache: 0 calls, $0
  npx rowtrace run     # no key needed
  ```

- Open a call in the call log: emails and phone numbers were masked before sending.
- Edit the `classify` prompt: the step becomes a draft, the full run refuses it, and the diff
  against the approved version is shown.
- Click `category` in `category_summary` to trace it back to `subject` and `body` and the prompt
  version.

Regenerate everything with `node examples/support-tickets/generate.mjs` after building core and
the CLI.
