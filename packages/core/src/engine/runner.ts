import type { LlmStep, Pipeline, FileFormat } from '../spec/schema.js';
import type { Engine, FileRef } from './types.js';
import type { RunEvent, RunMode, StepRunStatus } from './events.js';
import type { PluginRegistry, StepResult } from '../plugins/types.js';
import type { ProjectStore } from './store.js';
import type { CallRecord, RunRecord } from '../audit/types.js';
import type { PolicyResult } from '../policy/types.js';
import { buildGraph, upstreamClosure } from '../graph/index.js';
import { planPipeline, selectSteps, displayId, type Plan } from '../planner/index.js';
import { PolicySet } from '../policy/runner.js';
import { computeSignature, isGoverned } from '../approval/index.js';
import { pipelineHash } from '../hash/index.js';
import { estimateLlmStep, RunAbortedError } from '../llm/step.js';
import { errorMessage, RowtraceError } from '../util/errors.js';
import { sha256 } from '../util/sha256.js';

export const PREVIEW_PREFIX = '_rowtrace_preview_';

export function previewTableName(dataset: string): string {
  return `${PREVIEW_PREFIX}${dataset}`;
}

export interface RunOptions {
  pipeline: Pipeline;
  registry: PluginRegistry;
  engine: Engine;
  store: ProjectStore;
  mode?: RunMode;
  /** Step id (or dataset name) to run; its stale upstream steps run first. */
  target?: string;
  /** Allow draft LLM steps in a full run (local experiments only; marks the run non production). */
  allowDraft?: boolean;
  /** Rows used by preview runs. */
  sampleSize?: number;
  resolveFile(path: string): Promise<FileRef>;
  /** Content hash of a file, or undefined when it does not exist. */
  hashFile(path: string): Promise<string | undefined>;
  writeArtifact(name: string, bytes: Uint8Array, format: FileFormat): Promise<string>;
  getApiKey(provider: string): string | undefined;
  getProviderConfig?(provider: string): Record<string, unknown>;
  fetch?: import('../util/fetch.js').RtFetch;
  signal?: AbortSignal;
  onEvent?(event: RunEvent): void;
}

export interface StepOutcome {
  id: string;
  status: StepRunStatus;
  error?: string;
  result?: StepResult;
  durationMs?: number;
}

export interface RunOutcome {
  run: RunRecord;
  plan: Plan;
  steps: StepOutcome[];
  policyResults: PolicyResult[];
  /** Human readable reasons when the run was blocked before starting. */
  blockedReasons: string[];
}

function newRunId(): string {
  const t = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '');
  return `run_${t}_${sha256(String(Math.random()) + Date.now()).slice(0, 6)}`;
}

export async function computeSourceHashes(
  pipeline: Pipeline,
  registry: PluginRegistry,
  hashFile: RunOptions['hashFile'],
): Promise<Record<string, string | undefined>> {
  const graph = buildGraph(pipeline);
  const out: Record<string, string | undefined> = {};
  for (const node of graph.nodes.values()) {
    if (node.step.type !== 'source') continue;
    const step = node.step as Record<string, any>;
    const sourceType = registry.getSourceType(step.source ?? 'file');
    try {
      if (sourceType?.hash) {
        const {
          id: _i,
          type: _t,
          inputs: _in,
          output: _o,
          source: _s,
          ui: _u,
          description: _d,
          ...config
        } = step;
        out[node.id] = await sourceType.hash({
          config,
          hashFile: async (p) => (await hashFile(p)) ?? Promise.reject(new Error('missing')),
        });
      } else out[node.id] = sha256(JSON.stringify(step));
    } catch {
      out[node.id] = undefined;
    }
  }
  return out;
}

export async function existingOutputTables(
  pipeline: Pipeline,
  engine: Engine,
): Promise<Set<string>> {
  const graph = buildGraph(pipeline);
  const out = new Set<string>();
  for (const node of graph.nodes.values())
    if (node.output && (await engine.tableExists(node.output))) out.add(node.output);
  return out;
}

/** Plan with everything resolved from the engine and file system. */
export async function planRun(
  opts: Pick<RunOptions, 'pipeline' | 'registry' | 'engine' | 'store' | 'hashFile' | 'allowDraft'>,
): Promise<Plan> {
  return planPipeline({
    pipeline: opts.pipeline,
    registry: opts.registry,
    state: await opts.store.loadRunState(),
    sourceHashes: await computeSourceHashes(opts.pipeline, opts.registry, opts.hashFile),
    existingTables: await existingOutputTables(opts.pipeline, opts.engine),
    allowDraft: opts.allowDraft ?? false,
  });
}

/**
 * Runs a pipeline (or one step and its stale upstream steps). Only stale steps execute; LLM
 * rows already answered for the same signature come from the row cache. Policies are checked
 * before every LLM step and call, and again when the run finishes.
 */
export async function runPipeline(opts: RunOptions): Promise<RunOutcome> {
  const { pipeline, registry, engine, store } = opts;
  const mode: RunMode = opts.mode ?? 'full';
  const runId = newRunId();
  const startedAt = new Date();
  const emit = (e: RunEvent) => opts.onEvent?.(e);
  const sampleSize = opts.sampleSize ?? pipeline.settings?.preview_sample_size ?? 25;
  const graph = buildGraph(pipeline);
  if (graph.issues.some((i) => i.severity === 'error')) {
    throw new RowtraceError(
      `pipeline graph is invalid: ${graph.issues.map((i) => i.message).join('; ')}`,
      'spec.invalid',
    );
  }

  const state = await store.loadRunState();
  const plan = planPipeline({
    pipeline,
    registry,
    state,
    sourceHashes: await computeSourceHashes(pipeline, registry, opts.hashFile),
    existingTables: await existingOutputTables(pipeline, engine),
    allowDraft: opts.allowDraft ?? false,
    graph,
  });

  // Preview: the target runs on a sample even if it is a draft; upstream must be runnable.
  let targetId = opts.target;
  if (targetId && !graph.nodes.has(targetId) && graph.nodes.has(`@${targetId}`))
    targetId = `@${targetId}`;
  if (targetId && !graph.nodes.has(targetId))
    throw new RowtraceError(`no step or dataset named "${opts.target}"`, 'run.target');
  if (mode === 'preview' && !targetId)
    throw new RowtraceError('preview runs need a target step', 'run.target');

  const blockedReasons: string[] = [];
  let toRun: string[];
  if (mode === 'preview') {
    const target = plan.byId.get(targetId!)!;
    const upstream = upstreamClosure(graph, targetId!);
    for (const u of upstream) {
      const p = plan.byId.get(u)!;
      if (p.status === 'blocked')
        blockedReasons.push(`${displayId(u)}: ${p.reasons.map((r) => r.message).join('; ')}`);
    }
    const ownBlocks = target.reasons.filter(
      (r) => !['unapproved', 'approval_outdated', 'upstream_blocked'].includes(r.code),
    );
    if (target.status === 'blocked' && ownBlocks.length)
      blockedReasons.push(`${displayId(targetId!)}: ${ownBlocks.map((r) => r.message).join('; ')}`);
    toRun = [...upstream.filter((u) => plan.byId.get(u)!.status === 'stale'), targetId!];
  } else {
    const scope = targetId ? [...upstreamClosure(graph, targetId), targetId] : graph.order;
    for (const id of scope) {
      const p = plan.byId.get(id)!;
      if (p.status === 'blocked' && !p.reasons.every((r) => r.code === 'upstream_blocked')) {
        blockedReasons.push(`${displayId(id)}: ${p.reasons.map((r) => r.message).join('; ')}`);
      }
    }
    toRun = selectSteps(plan, targetId);
  }

  const policies = new PolicySet(pipeline, registry);
  const outcomes: StepOutcome[] = [];
  const spend = { total: 0, unknown: 0 };
  const callTotals = {
    calls: 0,
    models: new Set<string>(),
    input_tokens: 0,
    output_tokens: 0,
    cached: 0,
    failed: 0,
  };
  let pendingCalls: CallRecord[] = [];
  const flushCalls = async () => {
    const batch = pendingCalls;
    pendingCalls = [];
    await store.appendCalls(batch);
  };
  const recordCall = async (r: CallRecord) => {
    pendingCalls.push(r);
    if (r.status === 'cached') callTotals.cached++;
    else if (r.status !== 'policy_blocked') {
      callTotals.calls++;
      callTotals.models.add(r.model);
      callTotals.input_tokens += r.input_tokens;
      callTotals.output_tokens += r.output_tokens;
      if (r.status !== 'ok') callTotals.failed++;
    }
    if (pendingCalls.length >= 500) await flushCalls();
  };

  const finish = async (status: RunRecord['status']): Promise<RunOutcome> => {
    await flushCalls();
    if (status === 'ok' || status === 'failed') {
      const final = policies.finalCheck(pipeline, {
        costUsd: spend.total,
        calls: callTotals.calls,
        models: [...callTotals.models],
      });
      for (const f of final) {
        emit({
          type: 'policy',
          runId,
          policy: f.policy,
          decision: f.decision,
          ...(f.reason ? { reason: f.reason } : {}),
        });
        if (f.decision === 'block') status = 'failed';
      }
    }
    const finishedAt = new Date();
    const totals = {
      llm_calls: callTotals.calls,
      cache_hits: callTotals.cached,
      failures: callTotals.failed,
      input_tokens: callTotals.input_tokens,
      output_tokens: callTotals.output_tokens,
      cost_usd: Number(spend.total.toFixed(6)),
      cost_unknown_calls: spend.unknown,
      steps: Object.fromEntries(
        outcomes.map((o) => [
          o.id,
          {
            status: o.status,
            rows: o.result?.rowCount ?? null,
            ...(o.result?.stats ?? {}),
            ...(o.error ? { error: o.error } : {}),
          },
        ]),
      ),
      ...(blockedReasons.length ? { blocked: blockedReasons } : {}),
      ...(targetId ? { target: targetId } : {}),
    };
    const run: RunRecord = {
      run_id: runId,
      pipeline_hash: pipelineHash(pipeline),
      started_at: startedAt.toISOString(),
      finished_at: finishedAt.toISOString(),
      mode,
      status,
      allow_draft: Boolean(opts.allowDraft) || mode === 'preview',
      steps_run: outcomes.filter((o) => o.status === 'done').map((o) => o.id),
      totals_json: JSON.stringify(totals),
      policy_results_json: JSON.stringify(policies.allResults()),
    };
    await store.saveRun(run);
    emit({
      type: 'run_finished',
      runId,
      status,
      costUsd: spend.total,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
    });
    return { run, plan, steps: outcomes, policyResults: policies.allResults(), blockedReasons };
  };

  emit({ type: 'run_started', runId, mode, steps: toRun });
  if (blockedReasons.length) {
    for (const r of blockedReasons)
      emit({ type: 'log', runId, level: 'error', message: `blocked: ${r}` });
    return finish('blocked');
  }

  const failed = new Set<string>();
  let aborted: string | null = null;
  let policyBlocked = false;
  for (const id of toRun) {
    const node = graph.nodes.get(id)!;
    const step = node.step;
    const def = registry.getStepType(step.type)!;
    const isPreviewTarget = mode === 'preview' && id === targetId;
    const upstreamFailed = (graph.upstream.get(id) ?? []).filter((u) => failed.has(u));
    if (aborted || upstreamFailed.length) {
      const error = aborted
        ? `run stopped: ${aborted}`
        : `upstream error in ${upstreamFailed.map(displayId).join(', ')}`;
      outcomes.push({ id, status: 'blocked', error });
      failed.add(id);
      emit({ type: 'step_finished', runId, stepId: id, status: 'blocked', error, durationMs: 0 });
      continue;
    }
    emit({ type: 'step_started', runId, stepId: id });
    const t0 = Date.now();
    const inputTables: Record<string, string> = {};
    for (const input of node.inputs) inputTables[input] = input;
    const outputTable = node.output
      ? isPreviewTarget
        ? previewTableName(node.output)
        : node.output
      : undefined;
    try {
      if (opts.signal?.aborted) throw new RowtraceError('run cancelled', 'run.cancelled');
      const signature = isGoverned(step, registry) ? computeSignature(step, registry) : undefined;
      if (step.type === 'llm') {
        const est = await estimateLlmStep(step as LlmStep, engine, inputTables[node.inputs[0]!]!, {
          cache: store.cache,
          ...(isPreviewTarget ? { limitRows: (step as LlmStep).sample_size ?? sampleSize } : {}),
        });
        const pre = policies.preRun(
          pipeline,
          isPreviewTarget ? 'preview' : 'full',
          [est],
          spend.total,
        );
        for (const r of pre) {
          emit({
            type: 'policy',
            runId,
            stepId: id,
            policy: r.policy,
            decision: r.decision,
            ...(r.reason ? { reason: r.reason } : {}),
          });
        }
        const block = pre.find((r) => r.decision === 'block');
        if (block) throw new RunAbortedError(`${block.policy}: ${block.reason}`, block.policy);
      }
      const result = await def.execute({
        pipeline,
        step,
        engine,
        inputTables,
        ...(outputTable ? { outputTable } : {}),
        mode: isPreviewTarget ? 'preview' : 'full',
        runId,
        ...(opts.signal ? { signal: opts.signal } : {}),
        emit,
        resolveFile: opts.resolveFile,
        writeArtifact: opts.writeArtifact,
        services: {
          registry,
          policies,
          cache: store.cache,
          recordCall,
          getApiKey: opts.getApiKey,
          getProviderConfig: opts.getProviderConfig ?? (() => ({})),
          ...(opts.fetch ? { fetch: opts.fetch } : {}),
          sampleSize,
          ...(signature ? { stepSignature: signature } : {}),
          spend,
        },
      });
      await flushCalls();
      const durationMs = Date.now() - t0;
      outcomes.push({ id, status: 'done', result, durationMs });
      if (!isPreviewTarget) {
        state.steps[id] = {
          hash: plan.byId.get(id)!.hash,
          status: 'done',
          runId,
          finishedAt: new Date().toISOString(),
          ...(result.rowCount !== undefined ? { rowCount: result.rowCount } : {}),
          ...(signature ? { signature } : {}),
          ...(outputTable ? { table: outputTable } : {}),
        };
        await store.saveRunState(state);
      }
      for (const w of result.warnings ?? [])
        emit({ type: 'log', runId, stepId: id, level: 'warn', message: w });
      emit({
        type: 'step_finished',
        runId,
        stepId: id,
        status: 'done',
        ...(result.rowCount !== undefined ? { rowCount: result.rowCount } : {}),
        durationMs,
      });
    } catch (e) {
      await flushCalls();
      const error = errorMessage(e);
      const durationMs = Date.now() - t0;
      failed.add(id);
      outcomes.push({ id, status: 'error', error, durationMs });
      if (!isPreviewTarget) {
        state.steps[id] = {
          hash: plan.byId.get(id)!.hash,
          status: 'error',
          runId,
          finishedAt: new Date().toISOString(),
          error,
        };
        await store.saveRunState(state);
      }
      emit({ type: 'step_finished', runId, stepId: id, status: 'error', error, durationMs });
      if (e instanceof RunAbortedError || opts.signal?.aborted) aborted = error;
      if (e instanceof RunAbortedError && !opts.signal?.aborted) {
        policyBlocked = true;
        blockedReasons.push(`${displayId(id)}: ${error}`);
      }
    }
  }
  if (opts.signal?.aborted) return finish('cancelled');
  if (policyBlocked) return finish('blocked');
  return finish(failed.size ? 'failed' : 'ok');
}
