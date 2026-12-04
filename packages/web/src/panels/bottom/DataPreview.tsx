import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, type ColumnInfo, type Row } from '@rowtrace/core';
import { isPreviewTable, useApp } from '../../app/store';
import { Empty, Icon, formatNumber } from '../../lib/ui';
import { VirtualTable, cell, type VColumn } from './VirtualTable';

const PAGE = 500;

export function DataPreview() {
  const { session, previewDataset, dataVersion, showData, showLineage, exportDataset, doc } =
    useApp();
  const [tables, setTables] = useState<string[]>([]);
  const [schema, setSchema] = useState<ColumnInfo[] | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [, force] = useState(0);
  const pages = useRef(new Map<number, Row[] | 'loading'>());

  useEffect(() => {
    if (!session) return;
    void session.engine
      .listTables()
      .then((t) =>
        setTables(t.filter((x) => !x.startsWith('_rowtrace_') || isPreviewTable(x)).sort()),
      );
  }, [session, dataVersion]);

  useEffect(() => {
    let cancelled = false;
    pages.current = new Map();
    setSchema(null);
    setError(null);
    setCount(0);
    if (!session || !previewDataset) return;
    void (async () => {
      try {
        if (!(await session.engine.tableExists(previewDataset))) {
          if (!cancelled)
            setError(`${previewDataset} has not been computed yet. Run the step that produces it.`);
          return;
        }
        const [s, n] = await Promise.all([
          session.engine.getSchema(previewDataset),
          session.engine.rowCount(previewDataset),
        ]);
        if (!cancelled) {
          setSchema(s);
          setCount(n);
        }
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, previewDataset, dataVersion]);

  const load = useCallback(
    (page: number) => {
      if (!session || !previewDataset || pages.current.has(page)) return;
      pages.current.set(page, 'loading');
      const ds = previewDataset;
      void session.engine.readRows(ds, { offset: page * PAGE, limit: PAGE }).then(
        (rows) => {
          if (ds !== useApp.getState().previewDataset) return;
          pages.current.set(page, rows);
          force((x) => x + 1);
        },
        () => pages.current.delete(page),
      );
    },
    [session, previewDataset],
  );

  const getRow = (i: number): Row | undefined => {
    const p = pages.current.get(Math.floor(i / PAGE));
    return Array.isArray(p) ? p[i % PAGE] : undefined;
  };
  const onRange = (start: number, end: number) => {
    for (let p = Math.floor(start / PAGE); p <= Math.floor(end / PAGE); p++)
      if (!pages.current.has(p)) queueMicrotask(() => load(p));
  };

  const lineageable = previewDataset && !isPreviewTable(previewDataset) && doc;
  const columns: VColumn<Row>[] = (schema ?? []).map((c) => ({
    key: c.name,
    width: Math.min(260, Math.max(90, c.name.length * 8 + 40)),
    align: /INT|DOUBLE|DECIMAL|FLOAT|BIGINT|HUGEINT/i.test(c.type) ? 'right' : 'left',
    header: (
      <button
        className={`w-full truncate text-left ${lineageable ? 'hover:text-sky-700 hover:underline' : ''}`}
        title={lineageable ? `${c.name} (${c.type}) - click for lineage` : `${c.name} (${c.type})`}
        onClick={() => lineageable && showLineage(previewDataset!, c.name)}
        data-testid={`col-${c.name}`}
      >
        {c.name} <span className="font-normal text-slate-400">{c.type.toLowerCase()}</span>
      </button>
    ),
    render: (r) => cell(r[c.name]),
  }));

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-2 py-1">
        <select
          className="input w-auto py-0.5 text-[12px]"
          value={previewDataset ?? ''}
          onChange={(e) => showData(e.target.value || null)}
          data-testid="dataset-picker"
        >
          <option value="">Choose a dataset…</option>
          {tables.map((t) => (
            <option key={t} value={t}>
              {isPreviewTable(t) ? `${t.replace('_rowtrace_preview_', '')} (preview)` : t}
            </option>
          ))}
        </select>
        {schema && (
          <span className="text-[12px] text-slate-500" data-testid="row-count">
            {formatNumber(count)} rows · {schema.length} columns
          </span>
        )}
        {previewDataset && isPreviewTable(previewDataset) && (
          <span className="badge bg-violet-100 text-violet-800">
            preview only, never used downstream
          </span>
        )}
        <div className="flex-1" />
        {schema && previewDataset && !isPreviewTable(previewDataset) && (
          <>
            {(['csv', 'parquet', 'json'] as const).map((f) => (
              <button
                key={f}
                className="btn py-0.5 text-[12px]"
                onClick={() => void exportDataset(previewDataset, f)}
              >
                <Icon name="download" /> {f}
              </button>
            ))}
          </>
        )}
      </div>
      <div className="min-h-0 flex-1">
        {error ? (
          <Empty title="No data">{error}</Empty>
        ) : !previewDataset ? (
          <Empty title="Nothing selected">
            Select a dataset or step to see its data. Click a column header to trace its lineage.
          </Empty>
        ) : schema ? (
          <VirtualTable
            count={count}
            columns={columns}
            getRow={getRow}
            onRange={onRange}
            testId="data-grid"
            key={`${previewDataset}:${dataVersion}`}
          />
        ) : (
          <Empty title="Loading…" />
        )}
      </div>
    </div>
  );
}
