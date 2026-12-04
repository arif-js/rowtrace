import {
  approvalStatus,
  buildGraph,
  type Pipeline,
  type Plan,
  type PluginRegistry,
} from '@rowtrace/core';
import type { NodeBadge } from './ui';
import type { RunUiState } from '../app/store';

export interface NodeStatus {
  primary: NodeBadge;
  approval?: 'approved' | 'draft' | 'changed';
  reasons: string[];
}

export function nodeStatus(
  id: string,
  doc: Pipeline,
  plan: Plan | null,
  run: RunUiState,
  registry?: PluginRegistry,
): NodeStatus {
  const planned = plan?.byId.get(id);
  const reasons = planned?.reasons.map((r) => r.message) ?? [];
  let primary: NodeBadge = planned?.status ?? 'stale';
  const live = run.status[id];
  if (live === 'running') primary = 'running';
  else if (live === 'pending' && run.running) primary = 'pending';
  else if (live === 'error' || planned?.reasons.some((r) => r.code === 'last_run_failed'))
    primary = 'error';
  if (run.errors[id] && live === 'error') reasons.unshift(run.errors[id]!);
  const step = doc.steps.find((s) => s.id === id);
  let approval: NodeStatus['approval'];
  if (step?.type === 'llm' && step.prompt && step.model && step.provider) {
    try {
      approval = approvalStatus(step, registry).state;
    } catch {
      approval = 'draft';
    }
  }
  return { primary, ...(approval ? { approval } : {}), reasons };
}

/** Layered auto layout: x by depth, y by order within the layer. */
export function autoLayout(doc: Pipeline): Record<string, { x: number; y: number }> {
  const g = buildGraph(doc);
  const depth = new Map<string, number>();
  for (const id of g.order.length ? g.order : [...g.nodes.keys()]) {
    const ups = g.upstream.get(id) ?? [];
    depth.set(id, ups.length ? Math.max(...ups.map((u) => depth.get(u) ?? 0)) + 1 : 0);
  }
  const perLayer = new Map<number, number>();
  const out: Record<string, { x: number; y: number }> = {};
  for (const id of g.nodes.keys()) {
    const d = depth.get(id) ?? 0;
    const i = perLayer.get(d) ?? 0;
    perLayer.set(d, i + 1);
    out[id] = { x: 40 + d * 270, y: 40 + i * 130 };
  }
  return out;
}
