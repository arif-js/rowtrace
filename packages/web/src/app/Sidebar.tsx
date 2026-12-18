import { useRef } from 'react';
import { useApp } from './store';
import { Badge, formatBytes, Icon } from '../lib/ui';

export function Sidebar() {
  const { doc, plan, select, selected, importDataFiles, runs, dataFiles, auditReport, showData } =
    useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  if (!doc) return null;
  const status = (id: string) => plan?.byId.get(id)?.status;
  return (
    <aside className="flex w-60 shrink-0 flex-col overflow-y-auto border-r border-slate-200 bg-white">
      <div className="border-b border-slate-100 p-3">
        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".csv,.tsv,.parquet,.json,.jsonl,.ndjson"
          className="hidden"
          data-testid="file-input"
          onChange={(e) => {
            if (e.target.files?.length) void importDataFiles([...e.target.files]);
            e.target.value = '';
          }}
        />
        <button className="btn w-full justify-center" onClick={() => fileRef.current?.click()}>
          <Icon name="upload" /> Import data
        </button>
        <div className="mt-1 text-center text-[11px] text-slate-400">
          or drop files anywhere. Nothing is uploaded.
        </div>
      </div>
      <Section title="Datasets">
        {Object.entries(doc.datasets).length === 0 && (
          <div className="px-3 py-1 text-[12px] text-slate-400">No data yet.</div>
        )}
        {Object.entries(doc.datasets).map(([name, ds]) => {
          const file = dataFiles.find((f) => f.path === ds.path);
          return (
            <Row key={name} active={selected === `@${name}`} onClick={() => select(`@${name}`)}>
              <Icon name="file" className="h-3.5 w-3.5 text-slate-400" />
              <span className="flex-1 truncate">{name}</span>
              {file && <span className="text-[10px] text-slate-400">{formatBytes(file.size)}</span>}
              {status(`@${name}`) === 'blocked' && <Badge kind="blocked">missing</Badge>}
            </Row>
          );
        })}
      </Section>
      <Section title="Steps">
        {doc.steps.length === 0 && (
          <div className="px-3 py-1 text-[12px] text-slate-400">
            Add a step from the canvas toolbar.
          </div>
        )}
        {doc.steps.map((s) => (
          <Row key={s.id} active={selected === s.id} onClick={() => select(s.id)}>
            <span className="w-[68px] shrink-0 truncate text-[10px] font-semibold uppercase text-slate-400">
              {s.type}
            </span>
            <span className="flex-1 truncate">{s.id}</span>
            {status(s.id) && <Badge kind={status(s.id)!} />}
          </Row>
        ))}
      </Section>
      <Section title="Outputs">
        {doc.steps
          .filter((s) => s.output)
          .map((s) => (
            <Row key={s.output} onClick={() => showData(s.output!)}>
              <Icon name="database" className="h-3.5 w-3.5 text-slate-400" />
              <span className="flex-1 truncate">{s.output}</span>
            </Row>
          ))}
      </Section>
      <Section title="Runs">
        {runs.length === 0 && (
          <div className="px-3 py-1 text-[12px] text-slate-400">No runs yet.</div>
        )}
        {runs.slice(0, 8).map((r) => (
          <Row
            key={r.run_id}
            onClick={() => void auditReport(r.run_id, 'html')}
            title="Open audit report"
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${r.status === 'ok' ? 'bg-emerald-500' : r.status === 'blocked' ? 'bg-slate-400' : 'bg-red-500'}`}
            />
            <span className="flex-1 truncate text-[12px]">
              {new Date(r.started_at).toLocaleString()}
            </span>
            <span className="text-[10px] uppercase text-slate-400">{r.mode}</span>
          </Row>
        ))}
      </Section>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-slate-100 py-2">
      <div className="panel-title px-3 pb-1">{title}</div>
      {children}
    </div>
  );
}

function Row({
  children,
  onClick,
  active,
  title,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  active?: boolean;
  title?: string;
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={`flex w-full items-center gap-2 px-3 py-1 text-left hover:bg-slate-50 ${active ? 'bg-sky-50 text-sky-900' : ''}`}
    >
      {children}
    </button>
  );
}
