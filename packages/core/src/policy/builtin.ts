import { z } from 'zod';
import { builtinPoliciesSchema, type PiiKind } from '../spec/schema.js';
import type { PolicyDefinition } from './types.js';
import { detectPii, maskPii } from './pii.js';

const shape = builtinPoliciesSchema.shape;

export const modelsAllowedPolicy: PolicyDefinition<string[]> = {
  id: 'models_allowed',
  label: 'Model allowlist',
  description: 'Blocks LLM calls to models that are not on the list.',
  schema: shape.models_allowed.unwrap(),
  preRun({ config, estimates }) {
    return estimates.map(({ step }) =>
      config.includes(step.model)
        ? { decision: 'allow' as const, stepId: step.id }
        : {
            decision: 'block' as const,
            stepId: step.id,
            scope: 'step' as const,
            reason: `model ${step.model} is not in models_allowed (${config.join(', ')})`,
          },
    );
  },
  beforeCall({ config, model }) {
    return config.includes(model)
      ? { decision: 'allow' }
      : { decision: 'block', scope: 'step', reason: `model ${model} is not in models_allowed` };
  },
  finalCheck({ config, totals }) {
    const bad = totals.models.filter((m) => !config.includes(m));
    return bad.length
      ? { decision: 'block', reason: `calls used models not allowed: ${bad.join(', ')}` }
      : { decision: 'allow' };
  },
};

type PiiConfig = { mode: 'mask' | 'block' | 'off'; detect: PiiKind[] };

export const piiPolicy: PolicyDefinition<PiiConfig> = {
  id: 'pii',
  label: 'PII masking',
  description:
    'Detects emails, phone numbers and credit card numbers; masks them or blocks the row.',
  schema: shape.pii.unwrap() as unknown as z.ZodType<PiiConfig, z.ZodTypeDef, unknown>,
  beforeCall({ config, prompt }) {
    if (config.mode === 'off') return { decision: 'allow' };
    if (config.mode === 'block') {
      const found = detectPii(prompt, config.detect);
      if (found.length === 0) return { decision: 'allow' };
      const kinds = [...new Set(found.map((f) => f.kind))].join(', ');
      return { decision: 'block', scope: 'row', reason: `row contains PII (${kinds})` };
    }
    const masked = maskPii(prompt, config.detect);
    if (masked.count === 0) return { decision: 'allow' };
    return {
      decision: 'transform',
      prompt: masked.text,
      maskedCount: masked.count,
      reason: Object.entries(masked.byKind)
        .map(([k, n]) => `${n} ${k}`)
        .join(', '),
    };
  },
};

export const budgetPolicy: PolicyDefinition<number> = {
  id: 'budget_usd_per_run',
  label: 'Cost budget per run',
  description:
    'Refuses to start when the estimate is over budget and stops the run when spend crosses it.',
  schema: shape.budget_usd_per_run.unwrap(),
  preRun({ config, estimates, spentUsd }) {
    let total = spentUsd;
    const unknown: string[] = [];
    for (const e of estimates) {
      if (e.rowsToCall === 0) continue;
      if (e.estimatedCostUsd === null) unknown.push(e.step.id);
      else total += e.estimatedCostUsd;
    }
    if (total > config) {
      return [
        {
          decision: 'block',
          scope: 'run',
          reason: `estimated cost $${total.toFixed(4)} is over the budget of $${config}`,
        },
      ];
    }
    const note = unknown.length ? `; cost unknown for ${unknown.join(', ')}` : '';
    return [
      { decision: 'allow', reason: `estimated cost $${total.toFixed(4)} of $${config}${note}` },
    ];
  },
  beforeCall({ config, spend }) {
    if (spend.total >= config) {
      return {
        decision: 'block',
        scope: 'run',
        reason: `spend $${spend.total.toFixed(4)} reached the budget of $${config}`,
      };
    }
    return { decision: 'allow' };
  },
  finalCheck({ config, totals }) {
    return totals.costUsd > config
      ? {
          decision: 'block',
          reason: `run cost $${totals.costUsd.toFixed(4)} exceeded the budget of $${config}`,
        }
      : { decision: 'allow' };
  },
};

export const maxRowsPolicy: PolicyDefinition<number> = {
  id: 'max_rows_per_llm_step',
  label: 'Max rows per LLM step',
  description: 'Blocks an LLM step whose input has more rows than allowed.',
  schema: shape.max_rows_per_llm_step.unwrap(),
  preRun({ config, estimates }) {
    return estimates.map((e) =>
      e.rowCount > config
        ? {
            decision: 'block' as const,
            stepId: e.step.id,
            scope: 'step' as const,
            reason: `${e.rowCount} rows exceeds max_rows_per_llm_step (${config})`,
          }
        : { decision: 'allow' as const, stepId: e.step.id },
    );
  },
};

export const builtinPolicies: PolicyDefinition<any>[] = [
  modelsAllowedPolicy,
  piiPolicy,
  budgetPolicy,
  maxRowsPolicy,
];
