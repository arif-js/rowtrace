import type { Approval, LlmStep, Pipeline, StepSpec } from '../spec/schema.js';
import { canonicalJson } from '../util/canonical.js';
import { sha256 } from '../util/sha256.js';
import { RowtraceError } from '../util/errors.js';
import type { PluginRegistry } from '../plugins/types.js';

/** Governing fields of an LLM step. A change to any of them invalidates the approval. */
export const LLM_GOVERNING_FIELDS = [
  'prompt',
  'model',
  'provider',
  'params',
  'output_schema',
  'row_key',
  'system',
  'output_column',
] as const;

export function governingFieldsFor(step: StepSpec, registry?: PluginRegistry): readonly string[] {
  return registry?.getStepType(step.type)?.governingFields ?? LLM_GOVERNING_FIELDS;
}

export function governingSnapshot(
  step: StepSpec,
  registry?: PluginRegistry,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of governingFieldsFor(step, registry)) if (step[f] !== undefined) out[f] = step[f];
  return out;
}

/** sha256:<hex> over the canonical JSON of the governing fields. */
export function computeSignature(step: StepSpec, registry?: PluginRegistry): string {
  return 'sha256:' + sha256(canonicalJson(governingSnapshot(step, registry)));
}

export type ApprovalState = 'approved' | 'draft' | 'changed';

export interface ApprovalStatus {
  state: ApprovalState;
  signature: string;
  approval?: Approval;
  message: string;
}

export function isGoverned(step: StepSpec, registry?: PluginRegistry): boolean {
  const def = registry?.getStepType(step.type);
  return def ? Boolean(def.governed) : step.type === 'llm';
}

/**
 * approved: approval present and signature matches; changed: approval present but governing
 * fields changed since (treated as draft); draft: never approved.
 */
export function approvalStatus(step: StepSpec, registry?: PluginRegistry): ApprovalStatus {
  const signature = computeSignature(step, registry);
  const approval = (step as LlmStep).approval;
  if (!approval || approval.status !== 'approved') {
    return {
      state: 'draft',
      signature,
      ...(approval ? { approval } : {}),
      message: 'not approved yet',
    };
  }
  if (approval.signature !== signature) {
    return {
      state: 'changed',
      signature,
      approval,
      message: `changed since approval by ${approval.by} at ${approval.at}`,
    };
  }
  return {
    state: 'approved',
    signature,
    approval,
    message: `approved by ${approval.by} at ${approval.at}`,
  };
}

export interface ApproveOptions {
  by: string;
  note?: string;
  at?: Date | string;
}

/** Returns a new pipeline with the approval written into the step. */
export function approveStep(
  pipeline: Pipeline,
  stepId: string,
  options: ApproveOptions,
  registry?: PluginRegistry,
): Pipeline {
  const idx = pipeline.steps.findIndex((s) => s.id === stepId);
  if (idx < 0) throw new RowtraceError(`no step with id "${stepId}"`, 'approval.not_found');
  const step = pipeline.steps[idx]!;
  if (!isGoverned(step, registry))
    throw new RowtraceError(
      `step "${stepId}" is a ${step.type} step; only LLM steps need approval`,
      'approval.not_governed',
    );
  if (!options.by.trim()) throw new RowtraceError('approver name is required', 'approval.by');
  const at =
    options.at instanceof Date ? options.at : options.at ? new Date(options.at) : new Date();
  const approval: Approval = {
    status: 'approved',
    by: options.by.trim(),
    at: at.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    ...(options.note ? { note: options.note } : {}),
    signature: computeSignature(step, registry),
  };
  const steps = pipeline.steps.slice();
  steps[idx] = { ...step, approval };
  return { ...pipeline, steps };
}

export function revokeApproval(pipeline: Pipeline, stepId: string): Pipeline {
  return {
    ...pipeline,
    steps: pipeline.steps.map((s) => {
      if (s.id !== stepId) return s;
      const { approval: _a, ...rest } = s as LlmStep;
      return rest as StepSpec;
    }),
  };
}

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

/** Field level diff between two governing snapshots (e.g. the approved one and the current one). */
export function diffGoverning(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): FieldChange[] {
  const fields = new Set([...Object.keys(before), ...Object.keys(after)]);
  const out: FieldChange[] = [];
  for (const f of [...fields].sort()) {
    if (canonicalJson(before[f]) !== canonicalJson(after[f]))
      out.push({ field: f, before: before[f], after: after[f] });
  }
  return out;
}

/** Simple line diff for showing prompt changes. */
export function lineDiff(before: string, after: string): { op: ' ' | '-' | '+'; text: string }[] {
  const a = before.split('\n');
  const b = after.split('\n');
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i]![j] =
        a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const out: { op: ' ' | '-' | '+'; text: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ op: ' ', text: a[i]! });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) out.push({ op: '-', text: a[i++]! });
    else out.push({ op: '+', text: b[j++]! });
  }
  while (i < n) out.push({ op: '-', text: a[i++]! });
  while (j < m) out.push({ op: '+', text: b[j++]! });
  return out;
}
