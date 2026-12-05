import type { Pipeline } from '../spec/schema.js';
import type { Engine, ColumnInfo } from '../engine/types.js';
import type { PluginRegistry, StepLineage } from '../plugins/types.js';
import { buildGraph, type PipelineGraph } from '../graph/index.js';
import type { LineageGraph, LineageNode } from './types.js';
import { errorMessage } from '../util/errors.js';

export * from './types.js';
export { resolveSqlLineage, sqlLineage } from './sql.js';

export interface LineageResolverOptions {
  pipeline: Pipeline;
  registry: PluginRegistry;
  engine: Engine;
  /** Optional cache of step lineages keyed by node id (reuse across calls). */
  cache?: Map<string, StepLineage>;
}

/** Computes (and caches) the lineage of one node from the current table schemas. */
export async function stepLineage(
  opts: LineageResolverOptions,
  graph: PipelineGraph,
  nodeId: string,
): Promise<StepLineage | null> {
  const hit = opts.cache?.get(nodeId);
  if (hit) return hit;
  const node = graph.nodes.get(nodeId);
  if (!node || !node.output) return null;
  if (!(await opts.engine.tableExists(node.output))) return null;
  const def = opts.registry.getStepType(node.step.type);
  const outputColumns = await opts.engine.getSchema(node.output);
  const inputSchemas: Record<string, ColumnInfo[]> = {};
  for (const input of node.inputs) {
    if (await opts.engine.tableExists(input))
      inputSchemas[input] = await opts.engine.getSchema(input);
  }
  let result: StepLineage;
  if (!def?.lineage) {
    result = {
      columns: Object.fromEntries(
        outputColumns.map((c) => [
          c.name,
          { column: c.name, kind: 'unknown' as const, sources: [], partial: true },
        ]),
      ),
      partial: true,
      notes: [`step type ${node.step.type} does not report lineage`],
    };
  } else {
    try {
      result = await def.lineage({
        pipeline: opts.pipeline,
        step: node.step,
        inputSchemas,
        outputColumns,
        engine: opts.engine,
      });
    } catch (e) {
      result = {
        columns: Object.fromEntries(
          outputColumns.map((c) => [
            c.name,
            { column: c.name, kind: 'unknown' as const, sources: [], partial: true },
          ]),
        ),
        partial: true,
        notes: [errorMessage(e)],
      };
    }
  }
  opts.cache?.set(nodeId, result);
  return result;
}

const key = (dataset: string, column: string) => `${dataset}.${column}`;

/**
 * Full upstream path of a column: every column it depends on, step by step, back to the
 * source files and LLM prompts.
 */
export async function getColumnLineage(
  opts: LineageResolverOptions,
  dataset: string,
  column: string,
): Promise<LineageGraph> {
  const graph = buildGraph(opts.pipeline);
  const nodes: Record<string, LineageNode> = {};
  const edges: LineageGraph['edges'] = [];
  let partial = false;
  const queue: [string, string][] = [[dataset, column]];
  const seen = new Set<string>();
  while (queue.length) {
    const [ds, col] = queue.shift()!;
    const k = key(ds, col);
    if (seen.has(k)) continue;
    seen.add(k);
    const producer = graph.producers.get(ds);
    const node = producer ? graph.nodes.get(producer) : undefined;
    if (!node) {
      nodes[k] = { dataset: ds, column: col, kind: 'unknown', partial: true };
      partial = true;
      continue;
    }
    const lin = await stepLineage(opts, graph, node.id);
    const colLin =
      lin?.columns[col] ??
      Object.values(lin?.columns ?? {}).find((c) => c.column.toLowerCase() === col.toLowerCase());
    const n: LineageNode = {
      dataset: ds,
      column: col,
      stepId: node.id,
      stepType: node.step.type,
      kind: colLin?.kind ?? 'unknown',
      ...(colLin?.detail ? { detail: colLin.detail } : {}),
      ...(colLin?.signature ? { signature: colLin.signature } : {}),
      ...(node.step.type === 'source' && node.step.path ? { file: String(node.step.path) } : {}),
    };
    if (!lin) {
      n.partial = true;
      partial = true;
    } else if (!colLin || colLin.partial) {
      n.partial = true;
      partial = true;
    }
    nodes[k] = n;
    for (const src of colLin?.sources ?? []) {
      edges.push({ from: key(src.dataset, src.column), to: k });
      queue.push([src.dataset, src.column]);
    }
  }
  return { root: key(dataset, column), nodes, edges, partial };
}
