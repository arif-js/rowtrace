import { useRef, useState } from 'react';
import { errorMessage } from '@rowtrace/core';
import { useApp } from './store';
import { Icon } from '../lib/ui';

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
  return (
    <div className="min-h-full bg-gradient-to-b from-slate-50 to-white">
      <div className="mx-auto max-w-4xl px-6 py-14">
        <div className="mb-2 flex items-center gap-2">
          <img src="./favicon.svg" alt="" className="h-8 w-8" />
          <span className="text-2xl font-bold tracking-tight">rowtrace</span>
        </div>
        <h1 className="mb-3 text-3xl font-semibold tracking-tight text-slate-900">
          Data pipelines in your browser, with governed LLM steps.
        </h1>
        <p className="mb-8 max-w-2xl text-[15px] text-slate-600">
          Load CSV, Parquet or JSON, shape it with SQL and visual transforms, run an LLM over every
          row, and keep a full audit trail: every call is logged, every prompt is versioned, every
          change is approved. Your data never leaves this browser; LLM calls go straight to the
          provider with your own key.
        </p>
        <div className="mb-10 grid gap-4 md:grid-cols-3">
          <div className="rounded-lg border border-sky-200 bg-sky-50 p-4 md:col-span-1">
            <div className="mb-1 font-semibold">Try the demo</div>
            <p className="mb-3 text-slate-600">
              500 synthetic support tickets, a classification prompt, PII masking and a sample call
              log. No API key needed to explore.
            </p>
            <button
              className="btn btn-primary"
              disabled={busy}
              onClick={wrap(openDemo)}
              data-testid="open-demo"
            >
              <Icon name="play" /> Open demo project
            </button>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="mb-1 font-semibold">New project</div>
            <input
              className="input mb-2"
              placeholder="project name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) =>
                e.key === 'Enter' && wrap(() => createProject(name || 'my-pipeline'))()
              }
            />
            <button
              className="btn"
              disabled={busy}
              onClick={wrap(() => createProject(name || 'my-pipeline'))}
            >
              <Icon name="plus" /> Create
            </button>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="mb-1 font-semibold">Import a project</div>
            <p className="mb-3 text-slate-600">
              A zip with pipeline.yaml and a data folder, as exported by rowtrace.
            </p>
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
            <button className="btn" disabled={busy} onClick={() => zipRef.current?.click()}>
              <Icon name="upload" /> Import zip
            </button>
          </div>
        </div>
        {projects.length > 0 && (
          <div className="mb-10">
            <div className="panel-title mb-2">Your projects</div>
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
              {projects.map((p) => (
                <div key={p.id} className="flex items-center gap-3 px-4 py-2">
                  <button
                    className="flex-1 text-left font-medium text-sky-700 hover:underline"
                    onClick={() => void wrap(() => openProject(p.id))()}
                  >
                    {p.name}
                  </button>
                  <span className="text-[12px] text-slate-400">
                    {new Date(p.updatedAt).toLocaleString()}
                  </span>
                  <button
                    className="btn btn-ghost text-slate-400 hover:text-red-600"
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
          </div>
        )}
        <div className="grid gap-6 text-[13px] text-slate-600 md:grid-cols-3">
          <div>
            <div className="mb-1 font-semibold text-slate-800">Local first</div>
            Files, tables, run history and the call log are stored in this browser (
            {fsKind === 'opfs'
              ? 'Origin Private File System'
              : fsKind === 'indexeddb'
                ? 'IndexedDB'
                : 'memory only'}
            ). There is no server.
          </div>
          <div>
            <div className="mb-1 font-semibold text-slate-800">Governed LLM steps</div>
            Policies run before every call: model allowlist, PII masking, cost budget, row limits.
            Draft prompts only run as previews until approved.
          </div>
          <div>
            <div className="mb-1 font-semibold text-slate-800">Same file in CI</div>
            The pipeline is a plain pipeline.yaml. Run it with{' '}
            <code className="font-mono">npx rowtrace run</code> and fail the build on unapproved
            steps.
          </div>
        </div>
        {fsKind === 'memory' && (
          <div className="mt-8 rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
            This browser does not offer persistent storage to this page (OPFS and IndexedDB are
            unavailable), so projects are lost when you close the tab. Export your project as a zip
            to keep it.
          </div>
        )}
        {capabilities && (!capabilities.json || !capabilities.parquet) && (
          <div
            className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900"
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
      </div>
    </div>
  );
}
