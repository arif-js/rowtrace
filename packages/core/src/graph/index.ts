import type { Pipeline, StepSpec } from '../spec/schema.js';
import type { ValidationIssue } from '../plugins/types.js';

export type NodeKind = 'dataset' | 'step';

export interface GraphNode {
  /** Step id, or "@name" for datasets declared under `datasets:` */
  id: string;
  kind: NodeKind;
  step: StepSpec;
  inputs: string[];
  output?: string;
}

export interface PipelineGraph {
  nodes: Map<string, GraphNode>;
  /** dataset name -> producing node id */
  producers: Map<string, string>;
  upstream: Map<string, string[]>;
  downstream: Map<string, string[]>;
  /** Topological order (declaration order among independent nodes). Empty when there is a cycle. */
  order: string[];
  issues: ValidationIssue[];
}

export function datasetNodeId(name: string): string {
  return `@${name}`;
}

/** Datasets declared under `datasets:` become implicit source steps. */
export function datasetToStep(name: string, ds: Pipeline['datasets'][string]): StepSpec {
  const { source, description: _d, ...rest } = ds;
  return {
    ...rest,
    id: datasetNodeId(name),
    type: 'source',
    source: source ?? 'file',
    inputs: [],
    output: name,
  } as StepSpec;
}

export function buildGraph(pipeline: Pipeline): PipelineGraph {
  const nodes = new Map<string, GraphNode>();
  const producers = new Map<string, string>();
  const issues: ValidationIssue[] = [];

  for (const [name, ds] of Object.entries(pipeline.datasets ?? {})) {
    const step = datasetToStep(name, ds);
    nodes.set(step.id, { id: step.id, kind: 'dataset', step, inputs: [], output: name });
    producers.set(name, step.id);
  }

  pipeline.steps.forEach((step, index) => {
    const path = `steps[${index}]`;
    if (nodes.has(step.id)) {
      issues.push({
        path: `${path}.id`,
        stepId: step.id,
        severity: 'error',
        message: `duplicate step id "${step.id}"`,
      });
      return;
    }
    nodes.set(step.id, {
      id: step.id,
      kind: 'step',
      step,
      inputs: step.inputs ?? [],
      output: step.output,
    });
    if (step.output) {
      const existing = producers.get(step.output);
      if (existing) {
        const who = existing.startsWith('@')
          ? `dataset "${existing.slice(1)}"`
          : `step "${existing}"`;
        issues.push({
          path: `${path}.output`,
          stepId: step.id,
          severity: 'error',
          message: `output "${step.output}" is already produced by ${who}`,
        });
      } else producers.set(step.output, step.id);
    }
  });

  const upstream = new Map<string, string[]>();
  const downstream = new Map<string, string[]>();
  for (const id of nodes.keys()) {
    upstream.set(id, []);
    downstream.set(id, []);
  }
  for (const node of nodes.values()) {
    node.inputs.forEach((input, i) => {
      const producer = producers.get(input);
      if (!producer) {
        const idx = pipeline.steps.findIndex((s) => s.id === node.id);
        issues.push({
          path: `steps[${idx}].inputs[${i}]`,
          stepId: node.id,
          severity: 'error',
          message: `input "${input}" is not a dataset or the output of any step`,
        });
        return;
      }
      if (!upstream.get(node.id)!.includes(producer)) upstream.get(node.id)!.push(producer);
      if (!downstream.get(producer)!.includes(node.id)) downstream.get(producer)!.push(node.id);
    });
  }

  const order = topoSort([...nodes.keys()], upstream);
  if (!order) {
    const cycle = findCycle([...nodes.keys()], upstream);
    issues.push({
      path: 'steps',
      stepId: cycle[0],
      severity: 'error',
      message: `cycle detected: ${cycle.join(' -> ')}`,
    });
  }
  return { nodes, producers, upstream, downstream, order: order ?? [], issues };
}

/** Kahn's algorithm, stable with respect to the given order. Returns null on a cycle. */
export function topoSort(ids: string[], upstream: Map<string, string[]>): string[] | null {
  const remaining = new Map(ids.map((id) => [id, new Set(upstream.get(id) ?? [])]));
  const out: string[] = [];
  while (remaining.size) {
    const ready = ids.find(
      (id) => remaining.has(id) && [...remaining.get(id)!].every((u) => !remaining.has(u)),
    );
    if (!ready) return null;
    out.push(ready);
    remaining.delete(ready);
  }
  return out;
}

function findCycle(ids: string[], upstream: Map<string, string[]>): string[] {
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  let found: string[] = [];
  const visit = (id: string): boolean => {
    state.set(id, 1);
    stack.push(id);
    for (const u of upstream.get(id) ?? []) {
      if (state.get(u) === 1) {
        found = [...stack.slice(stack.indexOf(u)), u];
        return true;
      }
      if (!state.get(u) && visit(u)) return true;
    }
    stack.pop();
    state.set(id, 2);
    return false;
  };
  for (const id of ids) if (!state.get(id) && visit(id)) break;
  return found.reverse();
}

/** All transitive upstream node ids of `id` (excluding itself), in topological order. */
export function upstreamClosure(graph: PipelineGraph, id: string): string[] {
  const seen = new Set<string>();
  const walk = (n: string) => {
    for (const u of graph.upstream.get(n) ?? []) {
      if (!seen.has(u)) {
        seen.add(u);
        walk(u);
      }
    }
  };
  walk(id);
  return graph.order.filter((n) => seen.has(n));
}

export function downstreamClosure(graph: PipelineGraph, id: string): string[] {
  const seen = new Set<string>();
  const walk = (n: string) => {
    for (const d of graph.downstream.get(n) ?? []) {
      if (!seen.has(d)) {
        seen.add(d);
        walk(d);
      }
    }
  };
  walk(id);
  return graph.order.filter((n) => seen.has(n));
}
