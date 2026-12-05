# Approvals

Every LLM step is governed. Before a full run, its current definition must be approved by a
named person; until then it is a **draft** and only previews are allowed.

## What an approval is

An approval is a record written into `pipeline.yaml` under the step:

```yaml
- id: classify
  type: llm
  # ...
  approval:
    status: approved
    by: Ada Lovelace
    at: 2026-12-01T09:00:00Z
    note: checked 25 preview rows
    signature: sha256:7ee8cb67... # of the governing fields
```

The **signature** is a SHA-256 over the step's governing fields: `provider`, `model`, `params`,
`system`, `prompt`, `output_schema`, `row_key` and `output_column`. Fields that never change what
is sent or produced (`description`, `ui`, `batch_size`, `concurrency`, `sample_size`,
`approval`) are excluded, so renaming a label or changing the batch size never invalidates an
approval.

`rowtrace plan` and the web inspector compare the stored signature with the current definition
and report one of three states:

- **draft** &mdash; never approved; a full run is blocked.
- **changed** &mdash; the definition changed since it was approved; treated as a draft until
  approved again.
- **approved** &mdash; the signature matches; the step may run for real.

## Preview, approve, run

1. Edit the prompt, model or schema.
2. Preview the step on a sample (`run --step classify --preview`, or the Preview button in the
   web inspector). Previewing a draft is always allowed. The preview calls are cached under the
   step signature, so the later full run only calls the rows that were not previewed.
3. Approve the step:

   ```bash
   rowtrace approve classify --by "Ada Lovelace" --note "checked 25 preview rows"
   ```

   In the web app, use the approval box in the step inspector.

4. Run the full pipeline. The audit report records the approver, the time and the signature.

## Approval is a review gate, not access control

Approval is stored as a plain record: anyone who can edit `pipeline.yaml` can approve. To make it
a real gate, keep `pipeline.yaml` in version control and require a pull request review:

- An approval is a small, readable diff (one `approval:` block).
- CI runs `rowtrace run`, which exits `2` when an LLM step is a draft or its approval is outdated,
  failing the build until someone approves the new version in the same pull request.

See [`examples/rowtrace-ci.yml`](examples/rowtrace-ci.yml) for a workflow that does this.

## Revoking

Deleting the `approval:` block (or, in the web app, the Revoke button) returns the step to draft.
The row cache and call log are kept, so re-approving and rerunning costs nothing for rows already
answered.
