import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeChange,
  type OnConnectEnd,
  applyNodeChanges,
} from '@xyflow/react';
import { buildGraph, datasetNodeId } from '@rowtrace/core';
import { useApp } from '../app/store';
import { nodeTypes, type RtNodeData } from './nodes';
import { autoLayout, nodeStatus } from '../lib/status';
import { makeStep, STEP_TYPES } from './newStep';
import { Empty, Icon } from '../lib/ui';

function positionsKey(projectId: string) {
  return `rowtrace.layout.${projectId}`;
}

function Canvas() {
  const { doc, plan, run, select, selected, updateDoc, project, session } = useApp();
  const { screenToFlowPosition, fitView } = useReactFlow();
  const [saved, setSaved] = useState<Record<string, { x: number; y: number }>>({});
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    flow: { x: number; y: number };
    input?: string;
  } | null>(null);

  useEffect(() => {
    if (!project) return;
    try {
      setSaved(JSON.parse(localStorage.getItem(positionsKey(project.id)) ?? '{}'));
    } catch {
      setSaved({});
    }
  }, [project]);

  const nodeCount = doc ? Object.keys(doc.datasets).length + doc.steps.length : 0;
  useEffect(() => {
    // keep new nodes in view
    const t = setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1.1, duration: 200 }), 50);
    return () => clearTimeout(t);
  }, [nodeCount, fitView]);

  const built = useMemo(() => {
    if (!doc) return { nodes: [] as Node<RtNodeData>[], edges: [] as Edge[] };
    const g = buildGraph(doc);
    const auto = autoLayout(doc);
    const nodes: Node<RtNodeData>[] = [];
    for (const n of g.nodes.values()) {
      const step = n.step;
      const subtitle =
        n.kind === 'dataset'
          ? String(step.path ?? '')
          : step.type === 'llm'
            ? `${String(step.provider ?? '')} · ${String(step.model ?? '')}`
            : step.type === 'export'
              ? `${String(step.format ?? 'csv')} file`
              : step.type === 'transform'
                ? `${(step.ops as unknown[] | undefined)?.length ?? 0} operation(s)`
                : (step.inputs ?? []).join(', ');
      nodes.push({
        id: n.id,
        type: 'rt',
        position: saved[n.id] ?? auto[n.id] ?? { x: 0, y: 0 },
        selected: selected === n.id,
        data: {
          id: n.id,
          kind: n.kind,
          type: step.type,
          label: n.kind === 'dataset' ? n.id.slice(1) : n.id,
          subtitle,
          ...(n.output !== undefined ? { output: n.output } : {}),
          status: nodeStatus(n.id, doc, plan, run, session?.registry),
          ...(run.progress[n.id] ? { progress: run.progress[n.id] } : {}),
        },
      });
    }
    const edges: Edge[] = [];
    for (const [id, ups] of g.upstream) {
      for (const u of ups) {
        const ds = g.nodes.get(u)?.output;
        edges.push({
          id: `${u}->${id}`,
          source: u,
          target: id,
          animated: run.status[id] === 'running',
          label: g.nodes.get(u)?.kind === 'step' ? undefined : undefined,
          style: { stroke: '#94a3b8' },
          data: { dataset: ds },
        });
      }
    }
    return { nodes, edges };
  }, [doc, plan, run, saved, selected, session]);

  const [nodes, setNodes] = useState(built.nodes);
  useEffect(() => setNodes(built.nodes), [built.nodes]);

  const onNodesChange = useCallback(
    (changes: NodeChange<Node<RtNodeData>>[]) => {
      setNodes((ns) => applyNodeChanges(changes, ns));
      const moved = changes.filter((c) => c.type === 'position' && c.position && !c.dragging);
      if (moved.length && project) {
        setSaved((prev) => {
          const next = { ...prev };
          for (const c of moved) if (c.type === 'position' && c.position) next[c.id] = c.position;
          localStorage.setItem(positionsKey(project.id), JSON.stringify(next));
          return next;
        });
      }
    },
    [project],
  );

  const addStep = (type: string, input?: string) => {
    if (!doc) return;
    const step = makeStep(doc, type, input);
    if (menu && project) {
      const next = { ...saved, [step.id]: menu.flow };
      setSaved(next);
      localStorage.setItem(positionsKey(project.id), JSON.stringify(next));
    }
    updateDoc((d) => ({ ...d, steps: [...d.steps, step] }), { select: step.id });
    setMenu(null);
  };

  const onConnectEnd: OnConnectEnd = (event, state) => {
    if (state.isValid || !state.fromNode) return;
    const e = 'changedTouches' in event ? event.changedTouches[0]! : (event as MouseEvent);
    const fromOutput = (state.fromNode.data as RtNodeData).output;
    if (!fromOutput) return;
    setMenu({
      x: e.clientX,
      y: e.clientY,
      flow: screenToFlowPosition({ x: e.clientX, y: e.clientY }),
      input: fromOutput,
    });
  };

  const onConnect = (c: { source: string; target: string }) => {
    if (!doc) return;
    const src = built.nodes.find((n) => n.id === c.source)?.data.output;
    if (!src) return;
    updateDoc((d) => ({
      ...d,
      steps: d.steps.map((s) =>
        s.id === c.target && !s.inputs.includes(src) ? { ...s, inputs: [...s.inputs, src] } : s,
      ),
    }));
  };

  if (!doc) return null;
  const selectedOutput = selected
    ? selected.startsWith('@')
      ? selected.slice(1)
      : doc.steps.find((s) => s.id === selected)?.output
    : undefined;

  return (
    <div className="relative h-full" data-testid="canvas">
      <div className="absolute left-3 top-3 z-10 flex gap-1">
        {STEP_TYPES.map((t) => (
          <button
            key={t.type}
            className="btn bg-white"
            title={`Add a ${t.label} step${selectedOutput ? ` reading ${selectedOutput}` : ''}: ${t.hint}`}
            onClick={() => addStep(t.type, selectedOutput)}
            data-testid={`add-${t.type}`}
          >
            <Icon name="plus" /> {t.label}
          </button>
        ))}
        <button
          className="btn bg-white"
          title="Reset layout"
          onClick={() => {
            if (!project) return;
            localStorage.removeItem(positionsKey(project.id));
            setSaved({});
          }}
        >
          Auto layout
        </button>
      </div>
      {built.nodes.length === 0 ? (
        <Empty title="Start by importing data">
          Use Import data in the sidebar or drop a CSV, Parquet or JSON file here. Then add SQL,
          transform, LLM and export steps.
        </Empty>
      ) : (
        <ReactFlow
          nodes={nodes}
          edges={built.edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onNodeClick={(_, n) => select(n.id)}
          onPaneClick={() => {
            setMenu(null);
          }}
          onConnect={onConnect}
          onConnectEnd={onConnectEnd}
          fitView
          fitViewOptions={{ padding: 0.25, maxZoom: 1.1 }}
          minZoom={0.2}
        >
          <Background gap={16} color="#e2e8f0" />
          {built.nodes.length > 6 && (
            <MiniMap
              pannable
              zoomable
              className="!bg-slate-50"
              style={{ width: 140, height: 90 }}
            />
          )}
          <Controls showInteractive={false} />
        </ReactFlow>
      )}
      {menu && (
        <div
          className="fixed z-40 w-56 rounded-md border border-slate-200 bg-white py-1 shadow-lg"
          style={{ left: menu.x, top: menu.y }}
        >
          <div className="px-3 py-1 text-[11px] text-slate-500">New step reading {menu.input}</div>
          {STEP_TYPES.map((t) => (
            <button
              key={t.type}
              className="block w-full px-3 py-1.5 text-left hover:bg-slate-50"
              onClick={() => addStep(t.type, menu.input)}
            >
              <span className="font-medium">{t.label}</span>{' '}
              <span className="text-[11px] text-slate-500">{t.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PipelineCanvas() {
  return (
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>
  );
}

export { datasetNodeId };
