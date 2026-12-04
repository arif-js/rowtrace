import { createDefaultRegistry, parsePipeline, type Pipeline } from '../src/index.js';

export const registry = createDefaultRegistry();

export const DEMO_YAML = `version: 1
name: support-ticket-triage
datasets:
  tickets_raw:
    source: file
    path: data/tickets.csv
    format: csv
steps:
  - id: clean
    type: sql
    inputs: [tickets_raw]
    output: tickets_clean
    sql: |
      SELECT id, subject, body, created_at
      FROM tickets_raw
      WHERE body IS NOT NULL AND length(body) > 10
  - id: classify
    type: llm
    inputs: [tickets_clean]
    output: tickets_tagged
    row_key: id
    provider: anthropic
    model: claude-haiku-4-5
    params: { temperature: 0, max_tokens: 200 }
    prompt: |
      Classify this support ticket.
      Subject: {{subject}}
      Body: {{body}}
    output_schema:
      type: object
      properties:
        category: { type: string, enum: [billing, bug, shipping, account, other] }
        urgency: { type: integer, minimum: 1, maximum: 5 }
      required: [category, urgency]
    batch_size: 10
  - id: summary
    type: transform
    inputs: [tickets_tagged]
    output: urgency_by_category
    ops:
      - group_by: [category]
        aggregate: { avg_urgency: { avg: urgency }, tickets: { count: "*" } }
policies:
  models_allowed: [claude-haiku-4-5, gpt-4o-mini]
  pii: { mode: mask, detect: [email, phone, credit_card] }
  budget_usd_per_run: 5
  max_rows_per_llm_step: 50000
`;

export function demo(): Pipeline {
  return parsePipeline(DEMO_YAML, registry);
}
