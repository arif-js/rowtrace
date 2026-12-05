import type { ZodError } from 'zod';
import { pipelineSchema, stepBaseSchema, type Pipeline, type StepSpec } from './schema.js';
import { migratePipeline } from './migrate.js';
import { buildGraph } from '../graph/index.js';
import type { PluginRegistry, ValidationIssue } from '../plugins/types.js';
import { RowtraceError, errorMessage } from '../util/errors.js';

export interface ValidationResult {
  ok: boolean;
  pipeline?: Pipeline;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

function zodIssues(err: ZodError, prefix: string, stepId?: string): ValidationIssue[] {
  return err.issues.map((i) => {
    const path = [prefix, ...i.path.map(String)].filter(Boolean).join('.');
    let message = i.message;
    if (i.code === 'invalid_type' && /received undefined$/.test(i.message)) message = 'is required';
    if (i.code === 'unrecognized_keys') message = `unknown field(s): ${i.keys.join(', ')}`;
    if (i.code === 'invalid_union') message = 'invalid value; check the field names and types';
    return { path, message, severity: 'error' as const, ...(stepId ? { stepId } : {}) };
  });
}

/** Known non type-specific step keys. */
const BASE_KEYS = new Set(['id', 'type', 'description', 'inputs', 'output', 'ui']);

/**
 * Validates a parsed pipeline document: migrates it, checks the schema, every step against its
 * registered type, policies against registered policies, and the graph (cycles, missing inputs,
 * duplicate outputs). Error messages point at the step id.
 */
export function validatePipeline(input: unknown, registry: PluginRegistry): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  let doc: Record<string, unknown>;
  try {
    const migrated = migratePipeline(input);
    doc = migrated.document;
    for (const w of migrated.warnings)
      warnings.push({ path: 'version', message: w, severity: 'warning' });
  } catch (e) {
    return {
      ok: false,
      errors: [{ path: 'version', message: errorMessage(e), severity: 'error' }],
      warnings,
    };
  }

  const top = pipelineSchema.safeParse(doc);
  if (!top.success) {
    // Re-run step parsing individually to point at step ids where possible.
    const rawSteps = Array.isArray(doc.steps) ? doc.steps : [];
    const stepIssues: ValidationIssue[] = [];
    rawSteps.forEach((raw, i) => {
      const r = stepBaseSchema.safeParse(raw);
      const id =
        typeof (raw as { id?: unknown })?.id === 'string' ? (raw as { id: string }).id : undefined;
      if (!r.success) stepIssues.push(...zodIssues(r.error, `steps[${i}]`, id));
    });
    const other = zodIssues(top.error, '').filter((i) => !i.path.startsWith('steps.'));
    return { ok: false, errors: [...other, ...stepIssues], warnings };
  }
  const pipeline = top.data as Pipeline;

  // Dataset sources
  for (const [name, ds] of Object.entries(pipeline.datasets)) {
    const sourceType = registry.getSourceType(ds.source ?? 'file');
    if (!sourceType) {
      errors.push({
        path: `datasets.${name}.source`,
        message: `unknown source type "${ds.source}"`,
        severity: 'error',
      });
      continue;
    }
    const { source: _s, description: _d, ...config } = ds;
    const r = sourceType.schema.safeParse(config);
    if (!r.success) errors.push(...zodIssues(r.error, `datasets.${name}`));
  }

  // Steps
  const typedSteps: StepSpec[] = [];
  // Steps whose own config failed to parse skip the whole-pipeline checks below, which assume a
  // well-formed step and would otherwise report confusing follow-on errors.
  const invalidSteps = new Set<StepSpec>();
  pipeline.steps.forEach((step, i) => {
    const path = `steps[${i}]`;
    const def = registry.getStepType(step.type);
    if (!def) {
      errors.push({
        path: `${path}.type`,
        stepId: step.id,
        severity: 'error',
        message: `unknown step type "${step.type}" (known: ${registry
          .stepTypes()
          .map((t) => t.type)
          .join(', ')})`,
      });
      typedSteps.push(step);
      return;
    }
    const specific: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(step)) if (!BASE_KEYS.has(k)) specific[k] = v;
    const r = def.schema.safeParse(specific);
    if (!r.success) {
      errors.push(...zodIssues(r.error, path, step.id));
      typedSteps.push(step);
      invalidSteps.add(step);
      return;
    }
    const typed = { ...step, ...(r.data as object) } as StepSpec;
    typedSteps.push(typed);
    if (def.requiresOutput && !step.output) {
      errors.push({
        path: `${path}.output`,
        stepId: step.id,
        severity: 'error',
        message: `step "${step.id}" needs an output dataset name`,
      });
    }
    const n = step.inputs.length;
    if (def.minInputs !== undefined && n < def.minInputs) {
      errors.push({
        path: `${path}.inputs`,
        stepId: step.id,
        severity: 'error',
        message: `step "${step.id}" needs at least ${def.minInputs} input(s)`,
      });
    }
    if (def.maxInputs !== undefined && n > def.maxInputs) {
      errors.push({
        path: `${path}.inputs`,
        stepId: step.id,
        severity: 'error',
        message: `step "${step.id}" accepts at most ${def.maxInputs} input(s)`,
      });
    }
  });
  pipeline.steps = typedSteps;

  // Type specific checks that need the whole pipeline
  pipeline.steps.forEach((step) => {
    if (invalidSteps.has(step)) return;
    const def = registry.getStepType(step.type);
    if (!def?.validate) return;
    try {
      for (const issue of def.validate(step as never, pipeline))
        (issue.severity === 'warning' ? warnings : errors).push(issue);
    } catch (e) {
      errors.push({ path: 'steps', stepId: step.id, severity: 'error', message: errorMessage(e) });
    }
  });

  // Policies
  for (const [id, cfg] of Object.entries(pipeline.policies ?? {})) {
    const def = registry.getPolicy(id);
    if (!def) {
      errors.push({
        path: `policies.${id}`,
        severity: 'error',
        message: `unknown policy "${id}" (known: ${registry
          .policies()
          .map((p) => p.id)
          .join(', ')})`,
      });
      continue;
    }
    const r = def.schema.safeParse(cfg);
    if (!r.success) errors.push(...zodIssues(r.error, `policies.${id}`));
    else pipeline.policies[id] = r.data;
  }

  // Graph
  const graph = buildGraph(pipeline);
  for (const issue of graph.issues) (issue.severity === 'warning' ? warnings : errors).push(issue);

  return { ok: errors.length === 0, pipeline, errors, warnings };
}

export function assertValid(result: ValidationResult): Pipeline {
  if (!result.ok || !result.pipeline) {
    const lines = result.errors.map(
      (e) => `  - ${e.stepId ? `[${e.stepId}] ` : ''}${e.path}: ${e.message}`,
    );
    throw new RowtraceError(`pipeline is invalid:\n${lines.join('\n')}`, 'spec.invalid', {
      errors: result.errors,
    });
  }
  return result.pipeline;
}

export function formatIssues(issues: ValidationIssue[]): string {
  return issues
    .map(
      (e) =>
        `${e.severity === 'error' ? 'error' : 'warning'}: ${e.stepId ? `[${e.stepId}] ` : ''}${e.path}: ${e.message}`,
    )
    .join('\n');
}
