import { useRef, useState } from 'react';
import { errorMessage } from '@rowtrace/core';
import { useApp } from './store';
import { Badge, Icon, KindTile, Logo } from '../lib/ui';

export function Landing() {
  const {
    projects,
    openDemo,
    createProject,
    openProject,
    removeProject,
    importZip,
    fsKind,
    capabilities,
  } = useApp();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const zipRef = useRef<HTMLInputElement>(null);

  const wrap = (fn: () => Promise<void>) => async () => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      useApp.getState().toast('error', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const storageLabel =
    fsKind === 'opfs'
      ? 'Origin Private File System'
      : fsKind === 'indexeddb'
        ? 'IndexedDB'
        : 'memory only';

  const storageShort = fsKind === 'opfs' ? 'OPFS' : fsKind === 'indexeddb' ? 'IndexedDB' : 'Memory';

  return (
    <div className="min-h-full bg-paper text-ink selection:bg-cobalt-soft selection:text-cobalt-dark">
      {/* Minimal editorial masthead — no pills, no status dots */}
      <header className="border-b border-line bg-paper/90 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1040px] items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <Logo className="h-[22px] w-[22px]" />
            <span className="text-[16px] font-semibold tracking-[-0.03em] text-ink">rowtrace</span>
          </div>
          <nav className="flex items-center gap-5 text-[13px] text-muted">
            <a
              href="https://github.com/arif-js/rowtrace/blob/main/docs/cli.md"
              target="_blank"
              rel="noreferrer"
              className="transition-colors hover:text-ink"
            >
              CLI
            </a>
            <a
              href="https://github.com/arif-js/rowtrace/blob/main/docs/approvals.md"
              target="_blank"
              rel="noreferrer"
              className="hidden transition-colors hover:text-ink sm:inline"
            >
              Approvals
            </a>
            <a
              href="https://github.com/arif-js/rowtrace"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-ink transition-colors hover:text-cobalt"
            >
              <GitHubMark />
              GitHub
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1040px] px-6 pb-16 pt-12 md:pt-16">
        {/* Editorial Hero: typographic overline + commanding headline + split deck + full-width pipeline schematic */}
        <section className="mb-10">
          <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.08em] text-muted">
            DuckDB in the browser &amp; CLI &middot; Zero backend server
          </p>
          <h1 className="mb-7 max-w-3xl text-[32px] font-semibold leading-[1.08] tracking-[-0.04em] text-ink sm:text-[44px]">
            Data pipelines in your browser, with governed LLM steps.
          </h1>

          <div className="grid gap-6 border-t border-line-strong pt-6 md:grid-cols-12 md:gap-10">
            <p className="text-[15px] leading-[1.65] text-muted md:col-span-7">
              Load CSV, Parquet or JSON, shape it with SQL and visual transforms, run an LLM over
              every row, and keep a full audit trail: every call is logged, every prompt is
              versioned, every change is approved.
            </p>
            <p className="border-l-2 border-cobalt pl-4 text-[14px] leading-[1.6] text-ink md:col-span-5">
              Your data never leaves this browser; LLM calls go straight to the provider with your
              own key, and the same <code className="font-mono text-[12.5px]">pipeline.yaml</code>{' '}
              runs unchanged in CI.
            </p>
          </div>

          {/* Full-width 4-stage pipeline schematic */}
          <PipelineSchematic />
        </section>

        {/* Unified 3-cell workspace ledger */}
        <section
          aria-label="Start a workspace"
          className="mb-12 overflow-hidden rounded-xl border border-line bg-white shadow-[0_1px_3px_rgba(28,27,25,.04)]"
        >
          <div className="grid divide-y divide-line md:grid-cols-3 md:divide-x md:divide-y-0">
            {/* Cell 1: Bundled demo */}
            <div className="flex flex-col justify-between bg-[#F7F9FE] p-5">
              <div>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">
                    Try the demo
                  </h2>
                  <span className="font-mono text-[11px] text-cobalt-dark">No API key</span>
                </div>
                <p className="mb-5 text-[13px] leading-[1.55] text-muted">
                  500 synthetic support tickets, a classification prompt, PII masking and a sample
                  call log. No API key needed to explore.
                </p>
              </div>
              <button
                className="btn btn-primary h-9 w-full justify-center"
                disabled={busy}
                onClick={wrap(openDemo)}
                data-testid="open-demo"
              >
                <Icon name="play" className="h-3.5 w-3.5" /> Open demo project
              </button>
            </div>

            {/* Cell 2: New project */}
            <div className="flex flex-col justify-between p-5">
              <div>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">
                    New project
                  </h2>
                  <span className="font-mono text-[11px] text-faint">CSV / Parquet / JSON</span>
                </div>
                <p className="mb-4 text-[13px] leading-[1.55] text-muted">
                  Start an empty pipeline canvas stored locally in this browser.
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  className="input h-9 flex-1"
                  placeholder="project name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) =>
                    e.key === 'Enter' && wrap(() => createProject(name || 'my-pipeline'))()
                  }
                />
                <button
                  className="btn h-9 shrink-0 px-3.5"
                  disabled={busy}
                  onClick={wrap(() => createProject(name || 'my-pipeline'))}
                >
                  <Icon name="plus" /> Create
                </button>
              </div>
            </div>

            {/* Cell 3: Import zip */}
            <div className="flex flex-col justify-between p-5">
              <div>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">
                    Import a project
                  </h2>
                  <span className="font-mono text-[11px] text-faint">.zip</span>
                </div>
                <p className="mb-5 text-[13px] leading-[1.55] text-muted">
                  A zip with <code className="font-mono text-[12px] text-ink">pipeline.yaml</code>{' '}
                  and a <code className="font-mono text-[12px] text-ink">data</code> folder, as
                  exported by rowtrace.
                </p>
              </div>
              <div>
                <input
                  ref={zipRef}
                  type="file"
                  accept=".zip"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void wrap(() => importZip(f))();
                    e.target.value = '';
                  }}
                />
                <button
                  className="btn h-9 w-full justify-center"
                  disabled={busy}
                  onClick={() => zipRef.current?.click()}
                >
                  <Icon name="upload" /> Import zip
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Saved browser projects */}
        {projects.length > 0 && (
          <section className="mb-12">
            <div className="mb-2.5 flex items-baseline justify-between">
              <h2 className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">
                Your projects ({projects.length})
              </h2>
              <span className="font-mono text-[11px] text-faint">{storageShort}</span>
            </div>
            <div className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line bg-white">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-side"
                >
                  <KindTile type="source" />
                  <button
                    className="flex-1 truncate text-left font-mono text-[13px] font-medium text-ink group-hover:text-cobalt"
                    onClick={() => void wrap(() => openProject(p.id))()}
                  >
                    {p.name}
                  </button>
                  <span className="text-[12px] text-faint">
                    {new Date(p.updatedAt).toLocaleString()}
                  </span>
                  <button
                    className="btn btn-ghost h-7 w-7 justify-center px-0 text-faint hover:text-bad"
                    aria-label={`Delete ${p.name}`}
                    onClick={() =>
                      confirm(`Delete project ${p.name} and its data from this browser?`) &&
                      void wrap(() => removeProject(p.id))()
                    }
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Core guarantees — editorial numbered columns */}
        <section className="grid gap-8 md:grid-cols-3">
          <div className="border-t border-line pt-4">
            <div className="mb-1.5 flex items-baseline gap-2">
              <span className="font-mono text-[11px] text-faint">01</span>
              <h3 className="text-[14px] font-semibold text-ink">Local first</h3>
            </div>
            <p className="text-[13px] leading-[1.6] text-muted">
              Files, tables, run history and the call log are stored in this browser ({storageLabel}
              ). There is no server.
            </p>
          </div>

          <div className="border-t border-line pt-4">
            <div className="mb-1.5 flex items-baseline gap-2">
              <span className="font-mono text-[11px] text-faint">02</span>
              <h3 className="text-[14px] font-semibold text-ink">Governed LLM steps</h3>
            </div>
            <p className="text-[13px] leading-[1.6] text-muted">
              Policies run before every call: model allowlist, PII masking, cost budget, row limits.
              Draft prompts only run as previews until approved.
            </p>
          </div>

          <div className="border-t border-line pt-4">
            <div className="mb-1.5 flex items-baseline gap-2">
              <span className="font-mono text-[11px] text-faint">03</span>
              <h3 className="text-[14px] font-semibold text-ink">Same file in CI</h3>
            </div>
            <p className="text-[13px] leading-[1.6] text-muted">
              The pipeline is a plain{' '}
              <code className="font-mono text-[12px] text-ink">pipeline.yaml</code>. Run it with{' '}
              <code className="rounded border border-line bg-white px-1.5 py-0.5 font-mono text-[11px] text-ink">
                npx rowtrace run
              </code>{' '}
              and fail the build on unapproved steps.
            </p>
          </div>
        </section>

        {/* Runtime environment warnings */}
        {fsKind === 'memory' && (
          <div className="mt-8 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
            This browser does not offer persistent storage to this page (OPFS and IndexedDB are
            unavailable), so projects are lost when you close the tab. Export your project as a zip
            to keep it.
          </div>
        )}
        {capabilities && (!capabilities.json || !capabilities.parquet) && (
          <div
            className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900"
            data-testid="ext-warning"
          >
            Some DuckDB extensions could not be loaded (
            {[!capabilities.json && 'json', !capabilities.parquet && 'parquet']
              .filter(Boolean)
              .join(', ')}
            ). CSV pipelines work; Parquet, JSON files and column lineage need them. Self hosted
            builds include them when built with network access.
          </div>
        )}

        {/* Quiet footer */}
        <footer className="mt-14 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5 text-[12px] text-faint">
          <span>Apache-2.0 &middot; Keys stay in your browser</span>
          <div className="flex items-center gap-4">
            <a
              href="https://github.com/arif-js/rowtrace/blob/main/SECURITY.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-ink"
            >
              Security
            </a>
            <a
              href="https://github.com/arif-js/rowtrace"
              target="_blank"
              rel="noreferrer"
              className="hover:text-ink"
            >
              Source
            </a>
          </div>
        </footer>
      </main>
    </div>
  );
}

/** Full-width horizontal DAG schematic showing how a single pipeline.yaml flows through rowtrace. */
function PipelineSchematic() {
  return (
    <div
      aria-hidden="true"
      className="mt-8 overflow-hidden rounded-xl border border-line bg-white shadow-[0_1px_2px_rgba(28,27,25,.03)]"
    >
      <div className="grid divide-y divide-line md:grid-cols-4 md:divide-x md:divide-y-0">
        {/* Stage 1 */}
        <div className="p-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <KindTile type="source" />
              <span className="font-mono text-[10.5px] uppercase tracking-[0.04em] text-muted">
                Dataset
              </span>
            </div>
            <span className="font-mono text-[11px] text-faint md:hidden">↓</span>
            <span className="hidden font-mono text-[11px] text-faint md:inline">→</span>
          </div>
          <div className="font-mono text-[13px] font-medium text-ink">tickets_raw</div>
          <div className="mt-1 font-mono text-[11px] text-muted">data/tickets.csv · 500 rows</div>
        </div>

        {/* Stage 2 */}
        <div className="p-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <KindTile type="sql" />
              <span className="font-mono text-[10.5px] uppercase tracking-[0.04em] text-muted">
                SQL
              </span>
            </div>
            <span className="font-mono text-[11px] text-faint md:hidden">↓</span>
            <span className="hidden font-mono text-[11px] text-faint md:inline">→</span>
          </div>
          <div className="font-mono text-[13px] font-medium text-ink">clean</div>
          <div className="mt-1 truncate font-mono text-[11px] text-muted">
            SELECT id, subject, body …
          </div>
        </div>

        {/* Stage 3 */}
        <div className="bg-side/70 p-4">
          <div className="mb-2 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <KindTile type="llm" />
              <span className="font-mono text-[10.5px] uppercase tracking-[0.04em] text-muted">
                LLM
              </span>
            </div>
            <Badge kind="approved">Approved</Badge>
          </div>
          <div className="font-mono text-[13px] font-medium text-ink">classify</div>
          <div className="mt-1 truncate font-mono text-[11px] text-muted">
            [EMAIL_1] masked · haiku-4-5
          </div>
        </div>

        {/* Stage 4 */}
        <div className="p-4">
          <div className="mb-2 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <KindTile type="transform" />
              <span className="font-mono text-[10.5px] uppercase tracking-[0.04em] text-muted">
                Output &amp; Audit
              </span>
            </div>
            <Badge kind="fresh">fresh</Badge>
          </div>
          <div className="font-mono text-[13px] font-medium text-ink">tickets_tagged</div>
          <div className="mt-1 truncate font-mono text-[11px] text-muted">
            500 calls logged · HTML/JSON
          </div>
        </div>
      </div>

      {/* Bottom trace bar */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line-soft bg-side px-4 py-2 font-mono text-[11px] text-muted">
        <span className="min-w-0 truncate">
          pipeline.yaml &middot; signature <span className="text-ink">sha256:7ee8cb67…</span>{' '}
          approved by Ada Lovelace
        </span>
        <span className="shrink-0 text-ink">$ npx rowtrace run</span>
      </div>
    </div>
  );
}

function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 005.47 7.59c.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.5 7.5 0 014 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}
