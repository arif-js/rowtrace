import { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

export interface VColumn<T> {
  key: string;
  header: React.ReactNode;
  width: number;
  render: (row: T) => React.ReactNode;
  align?: 'left' | 'right';
}

/** Minimal virtualized grid: renders only visible rows, so a million rows stay smooth. */
export function VirtualTable<T>({
  rows,
  count,
  columns,
  getRow,
  onRowClick,
  selected,
  onRange,
  testId,
}: {
  rows?: T[];
  count?: number;
  columns: VColumn<T>[];
  getRow?: (i: number) => T | undefined;
  onRowClick?: (row: T, i: number) => void;
  selected?: number | null;
  onRange?: (start: number, end: number) => void;
  testId?: string;
}) {
  const parent = useRef<HTMLDivElement>(null);
  const total = count ?? rows?.length ?? 0;
  const v = useVirtualizer({
    count: total,
    getScrollElement: () => parent.current,
    estimateSize: () => 24,
    overscan: 20,
  });
  const items = v.getVirtualItems();
  if (onRange && items.length) onRange(items[0]!.index, items[items.length - 1]!.index);
  const width = columns.reduce((s, c) => s + c.width, 48);
  return (
    <div ref={parent} className="h-full overflow-auto text-[12px]" data-testid={testId}>
      <div style={{ width, minWidth: '100%' }}>
        <div className="sticky top-0 z-10 flex border-b border-slate-200 bg-slate-50 font-medium text-slate-600">
          <div className="w-12 shrink-0 px-2 py-1 text-right text-slate-400">#</div>
          {columns.map((c) => (
            <div
              key={c.key}
              className={`shrink-0 truncate border-l border-slate-200 px-2 py-1 ${c.align === 'right' ? 'text-right' : ''}`}
              style={{ width: c.width }}
            >
              {c.header}
            </div>
          ))}
        </div>
        <div style={{ height: v.getTotalSize(), position: 'relative' }}>
          {items.map((it) => {
            const row = getRow ? getRow(it.index) : rows![it.index];
            return (
              <div
                key={it.key}
                className={`absolute left-0 flex w-full border-b border-slate-100 ${onRowClick ? 'cursor-pointer hover:bg-sky-50' : ''} ${selected === it.index ? 'bg-sky-100' : ''}`}
                style={{ top: it.start, height: 24 }}
                onClick={() => row && onRowClick?.(row, it.index)}
              >
                <div className="w-12 shrink-0 px-2 py-0.5 text-right text-slate-400">
                  {it.index + 1}
                </div>
                {columns.map((c) => (
                  <div
                    key={c.key}
                    className={`shrink-0 truncate border-l border-slate-100 px-2 py-0.5 ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}
                    style={{ width: c.width }}
                  >
                    {row ? c.render(row) : <span className="text-slate-300">…</span>}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function cell(v: unknown): React.ReactNode {
  if (v === null || v === undefined) return <span className="text-slate-300">null</span>;
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
