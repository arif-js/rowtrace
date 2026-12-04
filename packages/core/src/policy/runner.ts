import type { Pipeline } from '../spec/schema.js';
import type { PluginRegistry } from '../plugins/types.js';
import type {
  AfterCallContext,
  CallContext,
  LlmStepEstimate,
  PolicyDecision,
  PolicyDefinition,
  PolicyResult,
} from './types.js';

interface ActivePolicy {
  def: PolicyDefinition<any>;
  config: unknown;
}

export interface CallCheckResult {
  prompt: string;
  maskedCount: number;
  blocked?: { policy: string; reason: string; scope: 'row' | 'step' | 'run' };
}

/** The policies configured for one pipeline, with result aggregation for the audit trail. */
export class PolicySet {
  readonly active: ActivePolicy[];
  readonly results: PolicyResult[] = [];
  private callAgg = new Map<string, PolicyResult>();

  constructor(pipeline: Pipeline, registry: PluginRegistry) {
    this.active = [];
    for (const [id, raw] of Object.entries(pipeline.policies ?? {})) {
      if (raw === undefined || raw === null) continue;
      const def = registry.getPolicy(id);
      if (!def) continue; // validation reports unknown policies
      const parsed = def.schema.safeParse(raw);
      if (!parsed.success) continue;
      this.active.push({ def, config: parsed.data });
    }
  }

  preRun(
    pipeline: Pipeline,
    mode: 'full' | 'preview',
    estimates: LlmStepEstimate[],
    spentUsd = 0,
  ): PolicyResult[] {
    const out: PolicyResult[] = [];
    for (const { def, config } of this.active) {
      if (!def.preRun) continue;
      for (const d of def.preRun({ config, pipeline, mode, estimates, spentUsd })) {
        const r: PolicyResult = {
          policy: def.id,
          phase: 'pre_run',
          decision: d.decision,
          ...(d.stepId ? { stepId: d.stepId } : {}),
          ...(d.reason ? { reason: d.reason } : {}),
        };
        out.push(r);
        this.results.push(r);
      }
    }
    return out;
  }

  beforeCall(ctx: Omit<CallContext<unknown>, 'config'>): CallCheckResult {
    let prompt = ctx.prompt;
    let maskedCount = 0;
    for (const { def, config } of this.active) {
      if (!def.beforeCall) continue;
      const d: PolicyDecision = def.beforeCall({ ...ctx, prompt, config });
      this.aggregate(def.id, ctx.step.id, d);
      if (d.decision === 'transform') {
        prompt = d.prompt;
        maskedCount += d.maskedCount ?? 0;
      } else if (d.decision === 'block') {
        return {
          prompt,
          maskedCount,
          blocked: { policy: def.id, reason: d.reason, scope: d.scope ?? 'row' },
        };
      }
    }
    return { prompt, maskedCount };
  }

  /** Applies transforms (masking) only, without blocking or recording. Used for cached rows. */
  maskOnly(ctx: Omit<CallContext<unknown>, 'config'>): string {
    let prompt = ctx.prompt;
    for (const { def, config } of this.active) {
      if (!def.beforeCall) continue;
      const d = def.beforeCall({ ...ctx, prompt, config, spend: { total: 0, unknown: 0 } });
      if (d.decision === 'transform') prompt = d.prompt;
    }
    return prompt;
  }

  afterCall(ctx: Omit<AfterCallContext<unknown>, 'config'>): void {
    for (const { def, config } of this.active) def.afterCall?.({ ...ctx, config });
  }

  finalCheck(
    pipeline: Pipeline,
    totals: { costUsd: number; calls: number; models: string[] },
  ): PolicyResult[] {
    const out: PolicyResult[] = [];
    for (const { def, config } of this.active) {
      if (!def.finalCheck) continue;
      const d = def.finalCheck({ config, pipeline, totals });
      const r: PolicyResult = {
        policy: def.id,
        phase: 'final',
        decision: d.decision,
        ...(d.reason ? { reason: d.reason } : {}),
      };
      out.push(r);
      this.results.push(r);
    }
    return out;
  }

  /** All results including aggregated per-call results. */
  allResults(): PolicyResult[] {
    return [...this.results, ...this.callAgg.values()];
  }

  private aggregate(policy: string, stepId: string, d: PolicyDecision) {
    const reasonKey = d.decision === 'block' ? d.reason : '';
    const key = `${policy}|${stepId}|${d.decision}|${reasonKey}`;
    let r = this.callAgg.get(key);
    if (!r) {
      r = { policy, phase: 'call', stepId, decision: d.decision, count: 0 };
      if (d.decision === 'block') r.reason = d.reason;
      this.callAgg.set(key, r);
    }
    r.count = (r.count ?? 0) + 1;
    if (d.decision === 'transform') r.maskedCount = (r.maskedCount ?? 0) + (d.maskedCount ?? 0);
  }
}
