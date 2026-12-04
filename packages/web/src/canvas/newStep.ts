import type { Pipeline, StepSpec } from '@rowtrace/core';

export const STEP_TYPES = [
  { type: 'sql', label: 'SQL', hint: 'SELECT over one or more datasets' },
  { type: 'transform', label: 'Transform', hint: 'filter, join, group, formula...' },
  { type: 'llm', label: 'LLM', hint: 'prompt over every row' },
  { type: 'export', label: 'Export', hint: 'CSV, Parquet or JSON file' },
] as const;

function unique(base: string, taken: Set<string>): string {
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}_${i}`;
  return name;
}

/** Creates a new step reading `input` with sensible defaults. */
export function makeStep(doc: Pipeline, type: string, input?: string): StepSpec {
  const ids = new Set([...doc.steps.map((s) => s.id), ...Object.keys(doc.datasets)]);
  const outputs = new Set([
    ...(doc.steps.map((s) => s.output).filter(Boolean) as string[]),
    ...Object.keys(doc.datasets),
  ]);
  const id = unique(type === 'llm' ? 'enrich' : type, ids);
  const inputs = input ? [input] : [];
  switch (type) {
    case 'sql':
      return {
        id,
        type,
        inputs,
        output: unique(`${input ?? 'result'}_query`, outputs),
        sql: `SELECT *\nFROM ${input ?? 'my_dataset'}\nLIMIT 100`,
      };
    case 'transform':
      return {
        id,
        type,
        inputs,
        output: unique(`${input ?? 'result'}_shaped`, outputs),
        ops: [{ filter: 'TRUE' }],
      };
    case 'llm':
      return {
        id,
        type,
        inputs,
        output: unique(`${input ?? 'result'}_enriched`, outputs),
        provider: 'anthropic',
        model: 'claude-haiku-4-5',
        params: { max_tokens: 200 },
        prompt: 'Summarize this row in one sentence:\n{{id}}',
        batch_size: 10,
      };
    case 'export':
      return { id, type, inputs, format: 'csv' };
    default:
      return { id, type, inputs, output: unique(`${input ?? 'result'}_${type}`, outputs) };
  }
}
