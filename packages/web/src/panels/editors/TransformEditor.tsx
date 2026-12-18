import { useMemo } from 'react';
import { compileTransform, errorMessage, type StepSpec, type TransformOp } from '@rowtrace/core';
import { useApp } from '../../app/store';
import { LazyEditor } from '../../lib/LazyEditor';
import { useSchema } from '../../lib/hooks';
import { Icon } from '../../lib/ui';
import type { Patch } from './StepEditor';

const KINDS = [
  'filter',
  'select',
  'drop',
  'rename',
  'formula',
  'join',
  'group_by',
  'sort',
  'limit',
  'dedupe',
] as const;
type Kind = (typeof KINDS)[number];
type AnyOp = Record<string, unknown>;

function kindOf(op: AnyOp): Kind {
  return (KINDS.find((k) => k in op) ?? 'filter') as Kind;
}

function defaultOp(kind: Kind, other?: string): AnyOp {
  switch (kind) {
    case 'filter':
      return { filter: 'TRUE' };
    case 'select':
    case 'drop':
      return { [kind]: ['id'] };
    case 'rename':
      return { rename: { old_name: 'new_name' } };
    case 'formula':
      return { formula: { new_column: '1 + 1' } };
    case 'join':
      return { join: other ?? 'other_dataset', on: ['id'], how: 'left' };
    case 'group_by':
      return { group_by: ['category'], aggregate: { n: { count: '*' } } };
    case 'sort':
      return { sort: ['-id'] };
    case 'limit':
      return { limit: 100 };
    case 'dedupe':
      return { dedupe: true };
  }
}

const list = (v: unknown) =>
  Array.isArray(v)
    ? v
        .map((x) =>
          typeof x === 'string'
            ? x
            : `${(x as { desc?: boolean }).desc ? '-' : ''}${(x as { column: string }).column}`,
        )
        .join(', ')
    : '';
const parseList = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
const mapText = (v: unknown) =>
  Object.entries((v ?? {}) as Record<string, string>)
    .map(([k, x]) => `${k} = ${x}`)
    .join('\n');
const parseMap = (s: string) =>
  Object.fromEntries(
    s
      .split('\n')
      .map((l) => l.split('='))
      .filter((p) => p.length >= 2 && p[0]!.trim())
      .map(([k, ...rest]) => [k!.trim(), rest.join('=').trim()]),
  );

export function TransformEditor({ step, patch }: { step: StepSpec; patch: Patch }) {
  const { doc } = useApp();
  const ops = useMemo(() => (Array.isArray(step.ops) ? step.ops : []) as AnyOp[], [step.ops]);
  const schema = useSchema(step.inputs[0]);
  // datasets used in joins must be inputs of the step too
  const setOps = (next: AnyOp[]) =>
    patch((s) => {
      const joined = next.map((o) => o.join).filter((j): j is string => typeof j === 'string');
      const inputs = [...s.inputs, ...joined.filter((j) => !s.inputs.includes(j))];
      return { ...s, inputs, ops: next };
    });
  const setOp = (i: number, op: AnyOp) => setOps(ops.map((o, n) => (n === i ? op : o)));
  const others = [
    ...Object.keys(doc!.datasets),
    ...(doc!.steps.map((s) => s.output).filter(Boolean) as string[]),
  ].filter((d) => d !== step.output && d !== step.inputs[0]);

  const sql = useMemo(() => {
    try {
      return compileTransform(step.inputs[0] ?? 'input', ops as TransformOp[]);
    } catch (e) {
      return `-- ${errorMessage(e)}`;
    }
  }, [step.inputs, ops]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="label mb-0">Operations (applied top to bottom)</span>
        <select
          className="input w-auto py-0.5 text-[12px]"
          value=""
          onChange={(e) =>
            e.target.value && setOps([...ops, defaultOp(e.target.value as Kind, others[0])])
          }
          data-testid="add-op"
        >
          <option value="">+ add operation</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {k.replace('_by', '')}
            </option>
          ))}
        </select>
      </div>
      {schema && (
        <div className="text-[11px] text-slate-500">
          Columns: {schema.map((c) => c.name).join(', ')}
        </div>
      )}
      {ops.length === 0 && (
        <div className="rounded border border-dashed border-slate-300 p-3 text-center text-[12px] text-slate-500">
          No operations yet. The output equals the input.
        </div>
      )}
      {ops.map((op, i) => (
        <OpCard
          key={i}
          op={op}
          others={others}
          onChange={(o) => setOp(i, o)}
          onRemove={() => setOps(ops.filter((_, n) => n !== i))}
          onMove={(d) => {
            const j = i + d;
            if (j < 0 || j >= ops.length) return;
            const next = ops.slice();
            [next[i], next[j]] = [next[j]!, next[i]!];
            setOps(next);
          }}
        />
      ))}
      <div>
        <span className="label">Generated SQL (read only)</span>
        <LazyEditor language="sql" readOnly height={160} value={sql} testId="transform-sql" />
      </div>
    </div>
  );
}

function OpCard({
  op,
  others,
  onChange,
  onRemove,
  onMove,
}: {
  op: AnyOp;
  others: string[];
  onChange: (o: AnyOp) => void;
  onRemove: () => void;
  onMove: (d: number) => void;
}) {
  const kind = kindOf(op);
  let body: React.ReactNode;
  switch (kind) {
    case 'filter':
      body = (
        <input
          className="input font-mono"
          value={String(op.filter ?? '')}
          placeholder="urgency >= 3 AND status = 'open'"
          onChange={(e) => onChange({ filter: e.target.value })}
        />
      );
      break;
    case 'select':
    case 'drop':
    case 'sort':
      body = (
        <input
          className="input font-mono"
          key={JSON.stringify(op)}
          defaultValue={list(op[kind])}
          placeholder={kind === 'sort' ? 'created_at, -urgency' : 'col_a, col_b'}
          onBlur={(e) => onChange({ [kind]: parseList(e.target.value) })}
        />
      );
      break;
    case 'dedupe':
      body = (
        <input
          className="input font-mono"
          key={JSON.stringify(op)}
          defaultValue={op.dedupe === true ? '' : list(op.dedupe)}
          placeholder="all columns (or list key columns)"
          onBlur={(e) => {
            const l = parseList(e.target.value);
            onChange({ dedupe: l.length ? l : true });
          }}
        />
      );
      break;
    case 'limit':
      body = (
        <input
          type="number"
          min={0}
          className="input"
          value={Number(op.limit ?? 0)}
          onChange={(e) => onChange({ limit: Math.max(0, Number(e.target.value) | 0) })}
        />
      );
      break;
    case 'rename':
    case 'formula':
      body = (
        <textarea
          className="input font-mono text-[12px]"
          rows={3}
          key={JSON.stringify(op)}
          defaultValue={mapText(op[kind])}
          placeholder={kind === 'rename' ? 'old_name = new_name' : 'subject_len = length(subject)'}
          onBlur={(e) => onChange({ [kind]: parseMap(e.target.value) })}
        />
      );
      break;
    case 'join':
      body = (
        <div className="grid grid-cols-2 gap-2">
          <select
            className="input"
            value={String(op.join)}
            onChange={(e) => onChange({ ...op, join: e.target.value })}
          >
            {[String(op.join), ...others.filter((o) => o !== op.join)].map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
          <select
            className="input"
            value={String(op.how ?? 'inner')}
            onChange={(e) => onChange({ ...op, how: e.target.value })}
          >
            {['inner', 'left', 'right', 'full'].map((h) => (
              <option key={h}>{h}</option>
            ))}
          </select>
          <input
            className="input col-span-2 font-mono"
            key={JSON.stringify(op)}
            defaultValue={
              Array.isArray(op.on) ? op.on.join(', ') : mapText(op.on).replace(/\n/g, ', ')
            }
            placeholder="key columns, or left = right"
            title="Same-named key columns (customer_id) or pairs (customer_id = id)"
            onBlur={(e) => {
              const parts = parseList(e.target.value);
              const on = parts.some((p) => p.includes('=')) ? parseMap(parts.join('\n')) : parts;
              onChange({ ...op, on });
            }}
          />
          <input
            className="input col-span-2 font-mono"
            key={JSON.stringify(op)}
            defaultValue={list(op.columns)}
            placeholder="columns to bring from the joined dataset (default all)"
            onBlur={(e) => {
              const columns = parseList(e.target.value);
              const { columns: _c, ...rest } = op;
              onChange(columns.length ? { ...rest, columns } : rest);
            }}
          />
        </div>
      );
      break;
    case 'group_by':
      body = (
        <div className="space-y-2">
          <input
            className="input font-mono"
            key={JSON.stringify(op)}
            defaultValue={list(op.group_by)}
            placeholder="group columns"
            onBlur={(e) => onChange({ ...op, group_by: parseList(e.target.value) })}
          />
          <textarea
            className="input font-mono text-[12px]"
            rows={3}
            key={JSON.stringify(op)}
            defaultValue={Object.entries(
              (op.aggregate ?? {}) as Record<string, Record<string, string>>,
            )
              .map(([k, v]) => `${k} = ${Object.keys(v)[0]}(${Object.values(v)[0]})`)
              .join('\n')}
            placeholder={'tickets = count(*)\navg_urgency = avg(urgency)'}
            title="One per line: name = fn(column). Functions: count, sum, avg, min, max, count_distinct, median, any_value, string_agg"
            onBlur={(e) => {
              const aggregate: Record<string, Record<string, string>> = {};
              for (const line of e.target.value.split('\n')) {
                const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([a-z_]+)\(\s*([^)]*)\s*\)\s*$/.exec(
                  line,
                );
                if (m) aggregate[m[1]!] = { [m[2]!]: m[3]!.trim() };
              }
              onChange({ ...op, aggregate });
            }}
          />
        </div>
      );
      break;
  }
  return (
    <div className="rounded border border-slate-200 p-2" data-testid={`op-${kind}`}>
      <div className="mb-1 flex items-center gap-1">
        <span className="flex-1 font-mono text-[11px] font-semibold uppercase text-slate-500">
          {kind.replace('_by', ' by')}
        </span>
        <button
          className="px-1 text-slate-400 hover:text-slate-700"
          onClick={() => onMove(-1)}
          aria-label="move up"
        >
          ↑
        </button>
        <button
          className="px-1 text-slate-400 hover:text-slate-700"
          onClick={() => onMove(1)}
          aria-label="move down"
        >
          ↓
        </button>
        <button
          className="px-1 text-slate-400 hover:text-red-600"
          onClick={onRemove}
          aria-label="remove operation"
        >
          <Icon name="trash" />
        </button>
      </div>
      {body}
    </div>
  );
}
