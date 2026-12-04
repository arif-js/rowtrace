import type { z } from 'zod';
import type { LlmStep, Pipeline } from '../spec/schema.js';
import type { Row } from '../engine/types.js';

export type PolicyDecision =
  | { decision: 'allow'; reason?: string }
  | { decision: 'transform'; prompt: string; reason?: string; maskedCount?: number }
  | {
      decision: 'block';
      reason: string;
      /** row: skip this row; step: stop this step; run: stop the whole run */
      scope?: 'row' | 'step' | 'run';
    };

export interface LlmStepEstimate {
  step: LlmStep;
  rowCount: number;
  /** rows that will actually be sent (rowCount minus cached rows, when known) */
  rowsToCall: number;
  avgInputTokens: number;
  maxOutputTokens: number;
  /** null when the model price is unknown */
  estimatedCostUsd: number | null;
}

export interface PreRunContext<C> {
  config: C;
  pipeline: Pipeline;
  mode: 'full' | 'preview';
  estimates: LlmStepEstimate[];
  /** USD already spent earlier in this run */
  spentUsd: number;
}

export interface CallContext<C> {
  config: C;
  step: LlmStep;
  provider: string;
  model: string;
  prompt: string;
  row: Row;
  spend: { total: number; unknown: number };
}

export interface AfterCallContext<C> extends CallContext<C> {
  costUsd: number | null;
  responseText: string | null;
}

export interface FinalCheckContext<C> {
  config: C;
  pipeline: Pipeline;
  totals: { costUsd: number; calls: number; models: string[] };
}

export interface PolicyDefinition<C = unknown> {
  /** Key under `policies:` in pipeline.yaml. */
  id: string;
  label: string;
  description?: string;
  schema: z.ZodType<C, z.ZodTypeDef, unknown>;
  /** Checked before any LLM call is made. Return one decision per affected step (stepId set). */
  preRun?(ctx: PreRunContext<C>): (PolicyDecision & { stepId?: string })[];
  /** Checked before every LLM call. May rewrite the prompt (transform) or block. */
  beforeCall?(ctx: CallContext<C>): PolicyDecision;
  afterCall?(ctx: AfterCallContext<C>): void;
  /** Checked when a run finishes; a block marks the run as not accepted. */
  finalCheck?(ctx: FinalCheckContext<C>): PolicyDecision;
}

export interface PolicyResult {
  policy: string;
  phase: 'pre_run' | 'call' | 'final';
  stepId?: string;
  decision: 'allow' | 'transform' | 'block';
  reason?: string;
  /** number of calls this result aggregates (call phase) */
  count?: number;
  maskedCount?: number;
}
