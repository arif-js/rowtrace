# Example: support ticket triage

500 support tickets are cleaned with SQL, classified by an LLM step (category and urgency as
structured JSON), summarised per category and exported.

```
tickets.csv → clean (sql) → classify (llm, approved) → summary (sql) → export
```

**All data is synthetic.** Names, email addresses (`example.com/.org/.net`) and phone numbers
(555-01xx) are made up by `packages/cli/scripts/generate-demo.mjs`.

**The bundled results do not come from a model.** The call log and row cache in `.rowtrace/`
were produced by a deterministic keyword classifier standing in for the model, so the demo runs
without an API key or cost. They show what the logs and reports look like; they are not a
measure of model quality. Change the prompt (or clear the cache) and run with your own key to
get real model output.

Things to try:

- Open it in the web app (_Open demo project_) or run it with the CLI:

  ```bash
  npx rowtrace plan    # every LLM row is answered from the cache: 0 calls, $0
  npx rowtrace run     # no key needed, 0 calls
  ```

- Open a call in the call log: emails and phone numbers were masked before sending.
- Edit the `classify` prompt: the step becomes a draft, the full run refuses it, and the diff
  against the approved version is shown.
- Click `category` in `category_summary` to trace it back to `subject` and `body` and the prompt
  version.
