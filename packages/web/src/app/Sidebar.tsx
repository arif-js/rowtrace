import { useRef } from 'react';
import { useApp } from './store';
import { Badge, dotClass, formatBytes, Icon, KindTile } from '../lib/ui';

export function Sidebar() {
  const { doc, plan, select, selected, importDataFiles, runs, dataFiles, auditReport, showData } =
    useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  if (!doc) return null;
  const status = (id: string) => plan?.byId.get(id)?.status;
  const datasets = Object.entries(doc.datasets);
  const outputs = doc.steps.filter((s) => s.output);
  return (
    <aside className="flex w-[232px] shrink-0 flex-col gap-[18px] overflow-y-auto border-r border-line bg-side px-2.5 py-3">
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
      <button
        className="flex flex-col items-center gap-[3px] rounded-[10px] border border-dashed border-line-strong bg-white p-3 hover:border-cobalt"
        onClick={() => fileRef.current?.click()}
      >
        <span className="flex items-center gap-1.5 font-medium">
          <Icon name="upload" /> Import data
        </span>
        <span className="text-[11px] text-muted">or drop files anywhere. Nothing is uploaded.</span>
      </button>
      <Section title="Datasets" count={datasets.length}>
        {datasets.length === 0 && <Hint>No data yet.</Hint>}
        {datasets.map(([name, ds]) => {
          const file = dataFiles.find((f) => f.path === ds.path);
          return (
            <Row key={name} active={selected === `@${name}`} onClick={() => select(`@${name}`)}>
              <Icon name="file" className="h-3.5 w-3.5 shrink-0 text-faint" />
              <span className="flex-1 truncate font-mono text-[12px]">{name}</span>
              {file && <span className="text-[11px] text-muted">{formatBytes(file.size)}</span>}
              {status(`@${name}`) === 'blocked' && <Badge kind="blocked">missing</Badge>}
            </Row>
          );
        })}
      </Section>
      <Section title="Steps" count={doc.steps.length}>
        {doc.steps.length === 0 && <Hint>Add a step from the canvas toolbar.</Hint>}
        {doc.steps.map((s) => {
          const st = status(s.id);
          return (
            <Row key={s.id} active={selected === s.id} onClick={() => select(s.id)}>
              <KindTile type={s.type} />
              <span className="flex-1 truncate font-mono text-[12px]">{s.id}</span>
              {st && (
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass(st)}`}
                  title={st}
                  aria-label={st}
                />
              )}
            </Row>
          );
        })}
      </Section>
      <Section title="Outputs">
        {outputs.map((s) => (
          <Row key={s.output} onClick={() => showData(s.output!)} title="Show data" small>
            <Icon name="database" className="h-3.5 w-3.5 shrink-0 text-faint" />
            <span className="flex-1 truncate font-mono text-[12px]">{s.output}</span>
          </Row>
        ))}
      </Section>
      <Section title="Runs">
        {runs.length === 0 && <Hint>No runs yet.</Hint>}
        {runs.slice(0, 8).map((r) => (
          <Row
            key={r.run_id}
            onClick={() => void auditReport(r.run_id, 'html')}
            title="Open audit report"
            small
          >
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${r.status === 'ok' ? 'bg-ok' : r.status === 'blocked' ? 'bg-[#B5B1A8]' : 'bg-bad'}`}
              aria-label={r.status}
            />
            <span className="flex-1 truncate text-[12px]">
              {new Date(r.started_at).toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
            <span className="text-[11px] text-muted">{r.mode}</span>
          </Row>
        ))}
      </Section>
    </aside>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex justify-between px-2 pb-1.5 text-[11px] font-medium text-muted">
        <span>{title}</span>
        {count !== undefined && <span>{count}</span>}
      </div>
      {children}
    </div>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <div className="px-2 py-1 text-[12px] text-muted">{children}</div>;
}

function Row({
  children,
  onClick,
  active,
  title,
  small,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  active?: boolean;
  title?: string;
  small?: boolean;
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-lg px-2 text-left ${small ? 'h-[30px]' : 'h-8'} ${
        active
          ? 'bg-white shadow-[0_0_0_1px_#E7E5E0,0_1px_2px_rgba(28,27,25,.05)]'
          : 'hover:bg-[#F1EFEA]'
      }`}
    >
      {children}
    </button>
  );
}
