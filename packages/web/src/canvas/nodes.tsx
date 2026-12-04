import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Badge, Icon } from '../lib/ui';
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

const ICONS: Record<string, string> = {
  source: 'file',
  sql: 'database',
  transform: 'wand',
  llm: 'sparkles',
  export: 'download',
};
const ACCENT: Record<string, string> = {
  source: 'border-l-slate-400',
  sql: 'border-l-sky-500',
  transform: 'border-l-teal-500',
  llm: 'border-l-violet-500',
  export: 'border-l-amber-500',
};

export function RtNode({ data, selected }: NodeProps & { data: RtNodeData }) {
  const s = data.status;
  return (
    <div
      className={`w-56 rounded-md border border-l-4 bg-white shadow-sm ${ACCENT[data.type] ?? 'border-l-slate-300'} ${
        selected ? 'border-sky-500 ring-2 ring-sky-200' : 'border-slate-200'
      }`}
      data-testid={`node-${data.id}`}
      title={s.reasons.join('\n')}
    >
      {data.kind === 'step' && (
        <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5 !bg-slate-400" />
      )}
      <div className="flex items-center gap-1.5 px-2.5 pt-2">
        <Icon name={ICONS[data.type] ?? 'file'} className="h-3.5 w-3.5 text-slate-500" />
        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
          {data.kind === 'dataset' ? 'dataset' : data.type}
        </span>
        <span className="flex-1" />
        {s.approval && (
          <Badge kind={s.approval}>{s.approval === 'approved' ? 'approved' : 'draft'}</Badge>
        )}
        <Badge kind={s.primary} />
      </div>
      <div className="truncate px-2.5 pb-0.5 pt-0.5 font-semibold text-slate-800">{data.label}</div>
      {data.subtitle && (
        <div className="truncate px-2.5 pb-1 text-[11px] text-slate-500">{data.subtitle}</div>
      )}
      {data.output && data.kind === 'step' && (
        <div className="flex items-center gap-1 border-t border-slate-100 px-2.5 py-1 text-[11px] text-slate-500">
          <Icon name="database" className="h-3 w-3" /> {data.output}
        </div>
      )}
      {data.progress && data.progress.rowsTotal > 0 && s.primary === 'running' && (
        <div className="px-2.5 pb-1.5">
          <div className="h-1 overflow-hidden rounded bg-slate-100">
            <div
              className="h-full bg-violet-500"
              style={{ width: `${(100 * data.progress.rowsDone) / data.progress.rowsTotal}%` }}
            />
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500">
            {data.progress.rowsDone}/{data.progress.rowsTotal} rows · {data.progress.rowsCached}{' '}
            cached · {data.progress.failures} failed
          </div>
        </div>
      )}
      {data.output !== undefined && (
        <Handle
          type="source"
          position={Position.Right}
          className="!h-2.5 !w-2.5 !bg-sky-500"
          title="Drag to add a step"
        />
      )}
    </div>
  );
}

export const nodeTypes = { rt: RtNode };
