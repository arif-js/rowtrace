import { z } from 'zod';
import { IDENTIFIER_RE } from '../util/sql.js';

export const CURRENT_SPEC_VERSION = 1;

export const identifier = z
  .string()
  .regex(
    IDENTIFIER_RE,
    'must start with a letter or underscore and contain only letters, digits and underscores',
  )
  .refine(
    (s) => !s.toLowerCase().startsWith('_rowtrace'),
    'names starting with _rowtrace are reserved',
  );

export const fileFormat = z.enum(['csv', 'parquet', 'json']);
export type FileFormat = z.infer<typeof fileFormat>;

export const datasetSchema = z
  .object({
    source: z.string().default('file'),
    path: z.string().min(1).optional(),
    format: fileFormat.optional(),
    options: z.record(z.string(), z.unknown()).optional(),
    description: z.string().optional(),
  })
  .passthrough();
export type DatasetSpec = z.infer<typeof datasetSchema>;

export const uiSchema = z.object({ x: z.number(), y: z.number() }).partial();

/** Fields every step has, regardless of type. Type specific fields are validated by the step type. */
export const stepBaseSchema = z
  .object({
    id: identifier,
    type: z.string().min(1),
    description: z.string().optional(),
    inputs: z.array(identifier).default([]),
    output: identifier.optional(),
    ui: uiSchema.optional(),
  })
  .passthrough();
export type StepBase = z.infer<typeof stepBaseSchema>;

// ---------- built in step configs ----------

export const sourceStepSchema = z
  .object({
    source: z.string().default('file'),
    path: z.string().min(1).optional(),
    format: fileFormat.optional(),
    options: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

export const sqlStepSchema = z.object({ sql: z.string().min(1, 'sql is required') });

const sortItem = z.union([
  z.string(),
  z.object({ column: z.string(), desc: z.boolean().optional() }),
]);
const aggFn = z.enum([
  'count',
  'sum',
  'avg',
  'min',
  'max',
  'count_distinct',
  'median',
  'any_value',
  'string_agg',
]);
export const aggregateSpec = z.record(
  z.string(),
  z
    .partialRecord(aggFn, z.string())
    .refine(
      (v) => Object.keys(v).length === 1,
      'each aggregate needs exactly one function, e.g. { avg: urgency }',
    ),
);

export const transformOpSchema = z.union([
  z.object({ filter: z.string().min(1) }).strict(),
  z.object({ select: z.array(z.string()).min(1) }).strict(),
  z.object({ drop: z.array(z.string()).min(1) }).strict(),
  z.object({ rename: z.record(z.string(), z.string()) }).strict(),
  z.object({ formula: z.record(z.string(), z.string()) }).strict(),
  z
    .object({
      join: z.string(),
      on: z.union([z.array(z.string()).min(1), z.record(z.string(), z.string())]),
      how: z.enum(['inner', 'left', 'right', 'full']).default('inner'),
      columns: z.array(z.string()).optional(),
    })
    .strict(),
  z.object({ group_by: z.array(z.string()), aggregate: aggregateSpec }).strict(),
  z.object({ sort: z.array(sortItem).min(1) }).strict(),
  z.object({ limit: z.number().int().nonnegative() }).strict(),
  z.object({ dedupe: z.union([z.literal(true), z.array(z.string()).min(1)]) }).strict(),
]);
export type TransformOp = z.infer<typeof transformOpSchema>;

export const transformStepSchema = z.object({
  ops: z.array(transformOpSchema).min(1, 'ops must contain at least one operation'),
});

export const approvalSchema = z.object({
  status: z.enum(['approved', 'draft']).default('approved'),
  by: z.string().min(1),
  at: z
    .union([z.string(), z.date()])
    .transform((v) => (v instanceof Date ? v.toISOString().replace('.000Z', 'Z') : v)),
  note: z.string().optional(),
  signature: z
    .string()
    .regex(/^sha256:[0-9a-f]{64}$/, 'signature must look like sha256:<64 hex chars>'),
});
export type Approval = z.infer<typeof approvalSchema>;

export const llmParamsSchema = z
  .object({
    temperature: z.number().min(0).max(2).optional(),
    max_tokens: z.number().int().positive().optional(),
    top_p: z.number().min(0).max(1).optional(),
  })
  .passthrough();

export const llmStepSchema = z.object({
  row_key: z.string().optional(),
  provider: z.string().min(1),
  model: z.string().min(1),
  params: llmParamsSchema.optional(),
  system: z.string().optional(),
  prompt: z.string().min(1, 'prompt is required'),
  output_schema: z.record(z.string(), z.unknown()).optional(),
  output_column: identifier.optional(),
  batch_size: z.number().int().positive().max(1000).optional(),
  concurrency: z.number().int().positive().max(64).optional(),
  sample_size: z.number().int().positive().optional(),
  approval: approvalSchema.optional(),
});
export type LlmStepConfig = z.infer<typeof llmStepSchema>;

export const exportStepSchema = z.object({
  format: z.enum(['csv', 'parquet', 'json']).default('csv'),
  path: z.string().optional(),
});

// ---------- policies ----------

export const piiKinds = ['email', 'phone', 'credit_card'] as const;
export type PiiKind = (typeof piiKinds)[number];

export const builtinPoliciesSchema = z.object({
  models_allowed: z.array(z.string().min(1)).optional(),
  pii: z
    .object({
      mode: z.enum(['mask', 'block', 'off']).default('mask'),
      detect: z.array(z.enum(piiKinds)).default([...piiKinds]),
    })
    .optional(),
  budget_usd_per_run: z.number().nonnegative().optional(),
  max_rows_per_llm_step: z.number().int().positive().optional(),
});

export const settingsSchema = z
  .object({
    preview_sample_size: z.number().int().positive().max(10000).optional(),
  })
  .passthrough();

export const pipelineSchema = z.object({
  version: z.number().int().positive(),
  name: z.string().min(1),
  description: z.string().optional(),
  datasets: z.record(identifier, datasetSchema).default({}),
  steps: z.array(stepBaseSchema).default([]),
  policies: z.record(z.string(), z.unknown()).default({}),
  settings: settingsSchema.optional(),
});

// ---------- public types ----------

export interface StepSpec extends StepBase {
  [key: string]: unknown;
}

export interface SqlStep extends StepSpec {
  type: 'sql';
  sql: string;
}
export interface TransformStep extends StepSpec {
  type: 'transform';
  ops: TransformOp[];
}
export interface LlmStep extends StepSpec, LlmStepConfig {
  type: 'llm';
}
export interface ExportStep extends StepSpec {
  type: 'export';
  format: 'csv' | 'parquet' | 'json';
  path?: string;
}
export interface SourceStep extends StepSpec {
  type: 'source';
  source?: string;
  path?: string;
  format?: FileFormat;
  options?: Record<string, unknown>;
}

export type Policies = z.infer<typeof builtinPoliciesSchema> & Record<string, unknown>;

export interface Pipeline {
  version: number;
  name: string;
  description?: string;
  datasets: Record<string, DatasetSpec>;
  steps: StepSpec[];
  policies: Policies;
  settings?: z.infer<typeof settingsSchema>;
}

export function isLlmStep(step: StepSpec): step is LlmStep {
  return step.type === 'llm';
}
