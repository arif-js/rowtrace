import { useEffect, useMemo, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import {
  errorMessage,
  getColumnLineage,
  type LineageGraph,
  type LineageNode,
} from '@rowtrace/core';
import { useApp } from '../../app/store';
import { Empty } from '../../lib/ui';

const KIND_CLS: Record<string, string> = {
  source: 'border-slate-400 bg-slate-50',
  direct: 'border-sky-300 bg-sky-50',
  expression: 'border-amber-300 bg-amber-50',
  aggregate: 'border-teal-300 bg-teal-50',
  llm: 'border-violet-400 bg-violet-50',
  unknown: 'border-red-300 bg-red-50',
};

type ColData = { node: LineageNode; root: boolean };

function ColumnNode({ data }: NodeProps<Node<ColData>>) {
  const n = data.node;
  return (
    <div
      className={`w-56 rounded border-2 px-2 py-1 text-[11px] shadow-sm ${KIND_CLS[n.kind] ?? ''} ${data.root ? 'ring-2 ring-sky-500' : ''}`}
    >
      <Handle type="target" position={Position.Left} className="!bg-slate-400" />
      <div className="truncate font-mono font-semibold">
        {n.dataset}.{n.column}
      </div>
      <div className="text-slate-500">
        {n.kind}
        {n.stepId ? ` · ${n.stepId}` : ''}
        {n.partial ? ' · partial' : ''}
      </div>
      {n.detail && (
        <div className="truncate font-mono text-slate-600" title={n.detail}>
          {n.detail}
        </div>
      )}
      {n.file && <div className="truncate text-slate-500">{n.file}</div>}
      {n.signature && (
        <div className="truncate font-mono text-[9px] text-violet-700" title={n.signature}>
          {n.signature.slice(0, 22)}…
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!bg-slate-400" />
    </div>
  );
}
const nodeTypes = { col: ColumnNode };

function layout(g: LineageGraph): { nodes: Node<ColData>[]; edges: Edge[] } {
  // depth = distance from the root following edges backwards (sources are further left)
  const incoming = new Map<string, string[]>();
  for (const e of g.edges) incoming.set(e.to, [...(incoming.get(e.to) ?? []), e.from]);
  const depth = new Map<string, number>([[g.root, 0]]);
  const queue = [g.root];
  while (queue.length) {
    const k = queue.shift()!;
    for (const from of incoming.get(k) ?? []) {
      const d = depth.get(k)! + 1;
      if ((depth.get(from) ?? -1) < d) {
        depth.set(from, d);
        queue.push(from);
      }
    }
  }
  const max = Math.max(0, ...depth.values());
  const perCol = new Map<number, number>();
  const nodes = Object.entries(g.nodes).map(([k, n]) => {
    const d = depth.get(k) ?? 0;
    const row = perCol.get(d) ?? 0;
    perCol.set(d, row + 1);
    return {
      id: k,
      type: 'col',
      position: { x: (max - d) * 280, y: row * 90 },
      data: { node: n, root: k === g.root },
    } as Node<ColData>;
  });
  const edges = g.edges.map((e, i) => ({
    id: `e${i}`,
    source: e.from,
    target: e.to,
    animated: g.nodes[e.to]?.kind === 'llm',
  }));
  return { nodes, edges };
}

export default function LineageTab() {
  const { lineageTarget, pipeline, session, dataVersion } = useApp();
  const [graph, setGraph] = useState<LineageGraph | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setGraph(null);
    setError(null);
    if (!lineageTarget || !pipeline || !session) return;
    getColumnLineage(
      { pipeline, registry: session.registry, engine: session.engine },
      lineageTarget.dataset,
      lineageTarget.column,
    ).then(
      (g) => !cancelled && setGraph(g),
      (e) => !cancelled && setError(errorMessage(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [lineageTarget, pipeline, session, dataVersion]);

  const flow = useMemo(() => (graph ? layout(graph) : null), [graph]);
  if (!lineageTarget)
    return (
      <Empty title="Column lineage">
        Open the data preview and click a column header to see where it comes from: which columns,
        expressions and prompts produced it.
      </Empty>
    );
  if (error) return <Empty title="Lineage unavailable">{error}</Empty>;
  if (!flow) return <Empty title="Resolving lineage…" />;
  return (
    <div className="relative h-full" data-testid="lineage-graph">
      <div className="absolute left-2 top-2 z-10 rounded bg-white/90 px-2 py-1 text-[12px] shadow">
        <span className="font-mono font-semibold">
          {lineageTarget.dataset}.{lineageTarget.column}
        </span>
        {graph?.partial && (
          <span className="ml-2 text-amber-700">
            partial: some expressions could not be resolved
          </span>
        )}
      </div>
      <ReactFlow
        nodes={flow.nodes}
        edges={flow.edges}
        nodeTypes={nodeTypes}
        fitView
        nodesConnectable={false}
      >
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
