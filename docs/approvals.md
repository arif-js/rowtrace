# Approvals

LLM steps are **governed**: a step's results can only reach full runs and exports after someone
approves its current definition.

## The signature

The approval signature is a SHA-256 over the step's governing fields: `prompt`, `system`,
`model`, `provider`, `params`, `output_schema`, `output_column` and `row_key`, serialised as
canonical JSON. Changing any of them changes the signature. Description, canvas position, batch
size and concurrency do not.

## Lifecycle

1. **Draft.** A new LLM step, or one whose signature no longer matches its approval. The canvas
   shows a `draft` badge.
2. **Preview.** Drafts can run on a sample. Preview results go to a preview table that no step
   reads and exports refuse.
3. **Approve.** In the web app: name and optional note in the step panel. In the CLI:

   ```bash
   rowtrace approve classify --by "Ada Lovelace" --note "checked 25 preview rows"
   ```

   Both write the approval into `pipeline.yaml`:

   ```yaml
   approval:
     status: approved
     by: Ada Lovelace
     at: '2026-12-04T10:12:00Z'
     note: checked 25 preview rows
     signature: sha256:4c1d...
   ```

4. **Change.** Editing a governing field makes the signature differ. The step is a draft again,
   and the web app shows a field-by-field diff (with a line diff for prompts) against the
   approved version.

## What drafts cannot do

- Full runs refuse to start while a stale LLM step is a draft (status `blocked`, CLI exit
  code 2).
- Export steps and the web app's export buttons refuse data produced by draft LLM steps.
- `rowtrace run --allow-draft` runs drafts anyway for local experiments. The run record and its
  audit report are marked **non-production**.

## Approvals are records, not access control

Anyone who can edit `pipeline.yaml` can write an approval; rowtrace has no accounts. To make
approval a real review gate, keep the pipeline in git and protect the branch:

1. A prompt change and its approval arrive in the same pull request, so reviewers see both the
   prompt diff and who approved it.
2. Require review on the files that hold your pipelines (e.g. with a CODEOWNERS entry).
3. Run `rowtrace run` in CI (see [CLI](cli.md#continuous-integration)): unapproved changes exit
   with code 2 and the job fails.
