import type { Pipeline } from '../spec/schema.js';
import { buildGraph, datasetNodeId, upstreamClosure, type PipelineGraph } from '../graph/index.js';
import { sourceContentHash, stepContentHash } from '../hash/index.js';
import { approvalStatus, isGoverned, type ApprovalState } from '../approval/index.js';
import type { PluginRegistry } from '../plugins/types.js';
import type { RunState } from './state.js';

export type PlanStatus = 'fresh' | 'stale' | 'blocked';

export type PlanReasonCode =
  | 'never_run'
  | 'definition_changed'
  | 'input_changed'
  | 'upstream_stale'
  | 'last_run_failed'
  | 'output_missing'
  | 'file_changed'
  | 'missing_file'
  | 'unapproved'
  | 'approval_outdated'
  | 'upstream_blocked'
  | 'unknown_type';

export interface PlanReason {
  code: PlanReasonCode;
  message: string;
}

export interface PlannedStep {
  id: string;
  kind: 'dataset' | 'step';
  type: string;
  status: PlanStatus;
  reasons: PlanReason[];
  hash: string;
  approval?: ApprovalState;
  output?: string;
}

export interface Plan {
  graph: PipelineGraph;
  steps: PlannedStep[];
  byId: Map<string, PlannedStep>;
}

export interface PlanInput {
  pipeline: Pipeline;
  registry: PluginRegistry;
  state: RunState;
  /** content hash per source dataset node id ("@name" or source step id). Missing = file not found. */
  sourceHashes: Record<string, string | undefined>;
  /** Tables that currently exist in the engine. If given, a missing output table makes a step stale. */
  existingTables?: Set<string>;
  /** Treat draft governed steps as runnable (CLI --allow-draft). */
  allowDraft?: boolean;
  graph?: PipelineGraph;
}

/**
 * Compares each node's content hash with the last run state and decides what is fresh, stale
 * or blocked, with reasons.
 */
export function planPipeline(input: PlanInput): Plan {
  const { pipeline, registry, state } = input;
  const graph = input.graph ?? buildGraph(pipeline);
  const steps: PlannedStep[] = [];
  const byId = new Map<string, PlannedStep>();
  const datasetHash = new Map<string, string>();

  for (const id of graph.order) {
    const node = graph.nodes.get(id)!;
    const step = node.step;
    const reasons: PlanReason[] = [];
    let status: PlanStatus = 'fresh';
    let hash: string;

    if (step.type === 'source') {
      const fileHash = input.sourceHashes[id];
      const {
        id: _i,
        type: _t,
        inputs: _in,
        output: _o,
        ui: _u,
        description: _d,
        ...config
      } = step;
      hash = sourceContentHash(fileHash ?? 'missing', undefined, config);
      if (fileHash === undefined) {
        status = 'blocked';
        reasons.push({
          code: 'missing_file',
          message: `file ${String(step.path ?? '')} was not found; import it first`,
        });
      }
    } else {
      const inputHashes = node.inputs.map((d) => datasetHash.get(d) ?? 'missing');
      hash = stepContentHash(step, inputHashes);
    }
    if (node.output) datasetHash.set(node.output, hash);

    const prev = state.steps[id];
    const planned: PlannedStep = {
      id,
      kind: node.kind,
      type: step.type,
      status,
      reasons,
      hash,
      ...(node.output ? { output: node.output } : {}),
    };

    if (!registry.getStepType(step.type)) {
      planned.status = 'blocked';
      reasons.push({ code: 'unknown_type', message: `unknown step type ${step.type}` });
    }

    if (isGoverned(step, registry)) {
      const a = approvalStatus(step, registry);
      planned.approval = a.state;
      if (a.state !== 'approved' && !input.allowDraft) {
        planned.status = 'blocked';
        reasons.push(
          a.state === 'changed'
            ? { code: 'approval_outdated', message: `${a.message}; approve again or run a preview` }
            : {
                code: 'unapproved',
                message: 'draft LLM step: preview it, then approve it before a full run',
              },
        );
      }
    }

    const upstreamBlocked = (graph.upstream.get(id) ?? []).filter(
      (u) => byId.get(u)?.status === 'blocked',
    );
    if (upstreamBlocked.length) {
      planned.status = 'blocked';
      reasons.push({
        code: 'upstream_blocked',
        message: `upstream blocked: ${upstreamBlocked.map(displayId).join(', ')}`,
      });
    }

    if (planned.status !== 'blocked') {
      const staleReasons: PlanReason[] = [];
      if (!prev) staleReasons.push({ code: 'never_run', message: 'has not run yet' });
      else {
        if (prev.status === 'error')
          staleReasons.push({
            code: 'last_run_failed',
            message: `last run failed: ${prev.error ?? 'error'}`,
          });
        if (prev.hash !== hash) {
          if (step.type === 'source')
            staleReasons.push({ code: 'file_changed', message: 'source data changed' });
          else {
            const upstreamChanged = (graph.upstream.get(id) ?? []).some((u) => {
              const p = byId.get(u);
              return p && (p.status === 'stale' || state.steps[u]?.hash !== p.hash);
            });
            staleReasons.push(
              upstreamChanged
                ? { code: 'input_changed', message: 'an input changed' }
                : { code: 'definition_changed', message: 'step definition changed' },
            );
          }
        }
        const staleUp = (graph.upstream.get(id) ?? []).filter(
          (u) => byId.get(u)?.status === 'stale',
        );
        if (staleUp.length && !staleReasons.some((r) => r.code === 'input_changed')) {
          staleReasons.push({
            code: 'upstream_stale',
            message: `upstream will rerun: ${staleUp.map(displayId).join(', ')}`,
          });
        }
        if (
          input.existingTables &&
          node.output &&
          !input.existingTables.has(node.output) &&
          prev.status === 'done'
        ) {
          staleReasons.push({
            code: 'output_missing',
            message: `output table ${node.output} is missing`,
          });
        }
      }
      if (staleReasons.length) {
        planned.status = 'stale';
        reasons.push(...staleReasons);
      }
    }
    steps.push(planned);
    byId.set(id, planned);
  }
  return { graph, steps, byId };
}

export function displayId(id: string): string {
  return id.startsWith('@') ? `dataset ${id.slice(1)}` : id;
}

/**
 * Which nodes to execute. With a target: its stale upstream nodes first, then the target
 * itself. Without: every stale node. Blocked nodes are never selected.
 */
export function selectSteps(plan: Plan, target?: string): string[] {
  if (target) {
    const id = plan.byId.has(target)
      ? target
      : plan.byId.has(datasetNodeId(target))
        ? datasetNodeId(target)
        : target;
    if (!plan.byId.has(id)) return [];
    const up = upstreamClosure(plan.graph, id).filter((u) => plan.byId.get(u)!.status === 'stale');
    return [...up, id];
  }
  return plan.steps.filter((s) => s.status === 'stale').map((s) => s.id);
}

export function planSummary(plan: Plan): { fresh: number; stale: number; blocked: number } {
  const out = { fresh: 0, stale: 0, blocked: 0 };
  for (const s of plan.steps) out[s.status]++;
  return out;
}
