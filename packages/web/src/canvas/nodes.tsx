import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Badge, KINDS, KindTile } from '../lib/ui';
import type { NodeStatus } from '../lib/status';
import type { StepProgress } from '../app/store';

export interface RtNodeData extends Record<string, unknown> {
  id: string;
  kind: 'dataset' | 'step';
  type: string;
  label: string;
  subtitle?: string;
  output?: string;
  status: NodeStatus;
  progress?: StepProgress;
}

export function RtNode({ data, selected }: NodeProps & { data: RtNodeData }) {
  const s = data.status;
  const typeLabel = KINDS[data.type]?.label ?? data.type;
  return (
    <div
      className={`w-[196px] rounded-xl border bg-white transition-shadow ${
        selected
          ? 'border-cobalt shadow-[0_0_0_4px_rgba(52,89,209,.12),0_4px_12px_rgba(28,27,25,.06)]'
          : 'border-line shadow-[0_1px_2px_rgba(28,27,25,.04)]'
      }`}
      data-testid={`node-${data.id}`}
      title={s.reasons.join('\n')}
    >
      {data.kind === 'step' && (
        <Handle
          type="target"
          position={Position.Left}
          className="!h-2 !w-2 !border-[1.5px] !border-[#B5B1A8] !bg-white"
        />
      )}
      <div className="flex flex-col gap-1.5 px-3 pb-2 pt-2.5">
        <div className="flex items-center gap-1.5">
          <KindTile type={data.type} />
          <span className="text-[11px] text-muted">
            {data.kind === 'dataset' ? 'Dataset' : typeLabel}
          </span>
          <span className="flex-1" />
          <Badge kind={s.primary} />
        </div>
        <div className="truncate font-mono text-[13px] font-medium">{data.label}</div>
        {data.subtitle && <div className="truncate text-[11px] text-muted">{data.subtitle}</div>}
        {s.approval && (
          <span className="self-start">
            <Badge kind={s.approval}>{s.approval === 'approved' ? 'Approved' : 'Draft'}</Badge>
          </span>
        )}
      </div>
      {data.progress && data.progress.rowsTotal > 0 && s.primary === 'running' && (
        <div className="px-3 pb-2">
          <div className="h-1 overflow-hidden rounded bg-line-soft">
            <div
              className="h-full bg-kind-llm"
              style={{ width: `${(100 * data.progress.rowsDone) / data.progress.rowsTotal}%` }}
            />
          </div>
          <div className="mt-0.5 text-[10px] text-muted">
            {data.progress.rowsDone}/{data.progress.rowsTotal} rows · {data.progress.rowsCached}{' '}
            cached · {data.progress.failures} failed
          </div>
        </div>
      )}
      {data.output && data.kind === 'step' && (
        <div className="flex items-center gap-1.5 border-t border-line-soft px-3 py-1.5 font-mono text-[11px] text-muted">
          <span className="text-[#B5B1A8]" aria-hidden="true">
            →
          </span>
          {data.output}
        </div>
      )}
      {data.output !== undefined && (
        <Handle
          type="source"
          position={Position.Right}
          className="!h-2 !w-2 !border-[1.5px] !border-white !bg-cobalt"
          title="Drag to add a step"
        />
      )}
    </div>
  );
}

export const nodeTypes = { rt: RtNode };
