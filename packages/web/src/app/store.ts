import { create } from 'zustand';
import {
  approveStep as approveInPipeline,
  approvalStatus,
  buildAuditReport,
  computeSignature,
  errorMessage,
  governingSnapshot,
  inferFormat,
  parseYamlDocument,
  planRun,
  renderAuditHtml,
  runPipeline,
  serializePipeline,
  validatePipeline,
  type LlmStep,
  type Pipeline,
  type Plan,
  type RunEvent,
  type RunOutcome,
  type RunRecord,
  type StepSpec,
  type ValidationIssue,
} from '@rowtrace/core';
import { getFs, type BinaryFs } from '../storage/fs';
import {
  deleteProject,
  exportProjectZip,
  listProjects,
  newProjectId,
  readProjectZip,
  touchProject,
  upsertProject,
  writeProjectFiles,
  type ProjectMeta,
} from '../storage/projects';
import { WasmEngine } from '../worker/engine';
import type { DuckCapabilities } from '../worker/duckdb';
import { ProjectSession } from './session';
import { getApiKey, getProviderConfig, getSettings } from './keys';
import { download } from '../lib/download';

export type BottomTab = 'data' | 'calls' | 'lineage' | 'runs' | 'policies' | 'yaml';

export interface StepProgress {
  rowsTotal: number;
  rowsDone: number;
  rowsCached: number;
  failures: number;
}

export interface RunUiState {
  running: boolean;
  runId?: string;
  mode?: 'full' | 'preview';
  target?: string;
  status: Record<string, 'pending' | 'running' | 'done' | 'error' | 'blocked' | 'skipped'>;
  errors: Record<string, string>;
  progress: Record<string, StepProgress>;
  costUsd: number;
  log: { level: 'info' | 'warn' | 'error'; message: string; at: string }[];
}

export interface Toast {
  id: number;
  kind: 'info' | 'error' | 'success';
  message: string;
}

interface AppState {
  ready: boolean;
  bootError?: string;
  fsKind?: BinaryFs['kind'];
  capabilities?: DuckCapabilities;
  projects: ProjectMeta[];
  session: ProjectSession | null;
  project: ProjectMeta | null;
  /** Editable pipeline document (may be invalid while editing). */
  doc: Pipeline | null;
  /** Last valid, normalized pipeline. */
  pipeline: Pipeline | null;
  yamlText: string;
  yamlError?: string;
  issues: ValidationIssue[];
  plan: Plan | null;
  selected: string | null;
  bottomTab: BottomTab;
  previewDataset: string | null;
  lineageTarget: { dataset: string; column: string } | null;
  run: RunUiState;
  lastOutcome: RunOutcome | null;
  runs: RunRecord[];
  dataVersion: number;
  callsVersion: number;
  toasts: Toast[];
  settingsOpen: boolean;
  dataFiles: { path: string; size: number }[];
  abort?: AbortController;

  init(): Promise<void>;
  refreshProjects(): Promise<void>;
  createProject(name: string): Promise<void>;
  openProject(id: string): Promise<void>;
  closeProject(): void;
  removeProject(id: string): Promise<void>;
  openDemo(): Promise<void>;
  importZip(file: File): Promise<void>;
  exportZip(includeLog: boolean): Promise<void>;
  importDataFiles(files: File[]): Promise<void>;
  updateDoc(fn: (doc: Pipeline) => Pipeline, opts?: { select?: string }): void;
  setYamlText(text: string): void;
  select(id: string | null): void;
  setBottomTab(tab: BottomTab): void;
  showData(dataset: string | null): void;
  showLineage(dataset: string, column: string): void;
  runAll(): Promise<void>;
  runStep(id: string): Promise<void>;
  previewStep(id: string): Promise<void>;
  cancelRun(): void;
  approve(stepId: string, by: string, note: string): Promise<void>;
  refreshPlan(): Promise<void>;
  exportDataset(dataset: string, format: 'csv' | 'parquet' | 'json'): Promise<void>;
  auditReport(runId: string, format: 'html' | 'json'): Promise<void>;
  toast(kind: Toast['kind'], message: string): void;
  dismissToast(id: number): void;
  setSettingsOpen(open: boolean): void;
}

const emptyRun = (): RunUiState => ({
  running: false,
  status: {},
  errors: {},
  progress: {},
  costUsd: 0,
  log: [],
});

let engine: WasmEngine | null = null;
let fs: BinaryFs | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let planTimer: ReturnType<typeof setTimeout> | null = null;
let toastId = 0;

function datasetNameFor(fileName: string, existing: Set<string>): string {
  let base = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/^([0-9])/, '_$1')
    .toLowerCase();
  if (!base || base.startsWith('_rowtrace')) base = 'data';
  let name = base;
  for (let i = 2; existing.has(name); i++) name = `${base}_${i}`;
  return name;
}

export const useApp = create<AppState>((set, get) => {
  const validateDoc = (doc: Pipeline) => {
    const session = get().session;
    if (!session) return;
    const r = validatePipeline(JSON.parse(JSON.stringify(doc)), session.registry);
    set({ issues: [...r.errors, ...r.warnings], pipeline: r.ok ? r.pipeline! : null });
    if (r.ok) schedulePlan();
  };

  const schedulePlan = () => {
    if (planTimer) clearTimeout(planTimer);
    planTimer = setTimeout(() => void get().refreshPlan(), 150);
  };

  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const { session, doc, project } = get();
      if (!session || !doc || !project) return;
      await session.writePipelineText(serializePipeline(doc));
      await touchProject(fs!, project.id, doc.name);
    }, 400);
  };

  const loadSessionData = async (session: ProjectSession) => {
    const [runs, dataFiles] = await Promise.all([session.listRuns(), session.dataFiles()]);
    session.artifacts = (await session.listArtifacts()).map((p) => ({
      name: p.replace(/^exports\//, ''),
      path: p,
      at: '',
    }));
    set({ runs: runs.slice().reverse(), dataFiles });
  };

  const onEvent = (e: RunEvent) => {
    const run = { ...get().run };
    const at = new Date().toISOString();
    switch (e.type) {
      case 'run_started':
        run.runId = e.runId;
        run.status = Object.fromEntries(e.steps.map((s) => [s, 'pending' as const]));
        break;
      case 'step_started':
        run.status = { ...run.status, [e.stepId]: 'running' };
        break;
      case 'step_progress':
        run.progress = {
          ...run.progress,
          [e.stepId]: {
            rowsTotal: e.rowsTotal,
            rowsDone: e.rowsDone,
            rowsCached: e.rowsCached,
            failures: e.failures,
          },
        };
        run.costUsd = e.costUsd;
        break;
      case 'step_finished':
        run.status = {
          ...run.status,
          [e.stepId]: e.status === 'done' ? 'done' : e.status === 'blocked' ? 'blocked' : 'error',
        };
        if (e.error) run.errors = { ...run.errors, [e.stepId]: e.error };
        run.log = [
          ...run.log,
          {
            level: e.status === 'done' ? 'info' : 'error',
            message: `${e.stepId}: ${e.status}${e.rowCount !== undefined ? ` (${e.rowCount} rows)` : ''}${e.error ? ` - ${e.error}` : ''}`,
            at,
          },
        ];
        break;
      case 'policy':
        if (e.decision === 'block')
          run.log = [
            ...run.log,
            {
              level: 'error',
              message: `policy ${e.policy} blocked${e.stepId ? ` ${e.stepId}` : ''}: ${e.reason ?? ''}`,
              at,
            },
          ];
        else if (e.reason)
          run.log = [...run.log, { level: 'info', message: `policy ${e.policy}: ${e.reason}`, at }];
        break;
      case 'log':
        run.log = [
          ...run.log,
          { level: e.level, message: e.stepId ? `${e.stepId}: ${e.message}` : e.message, at },
        ];
        break;
      case 'run_finished':
        run.costUsd = e.costUsd;
        break;
    }
    set({ run });
  };

  const execute = async (mode: 'full' | 'preview', target?: string) => {
    const { session, pipeline, run } = get();
    if (run.running) return;
    if (!session || !pipeline) {
      get().toast('error', 'Fix the pipeline errors before running.');
      return;
    }
    const abort = new AbortController();
    set({ run: { ...emptyRun(), running: true, mode, ...(target ? { target } : {}) }, abort });
    try {
      const outcome = await runPipeline({
        pipeline,
        registry: session.registry,
        engine: session.engine,
        store: session.store,
        mode,
        ...(target ? { target } : {}),
        sampleSize: getSettings().sampleSize,
        resolveFile: session.resolveFile,
        hashFile: session.hashFile,
        writeArtifact: session.writeArtifact,
        getApiKey,
        getProviderConfig,
        signal: abort.signal,
        onEvent,
      });
      set({ lastOutcome: outcome });
      const ran = outcome.steps.filter((s) => s.status === 'done').map((s) => s.id);
      const graphOutputs = ran
        .map((id) =>
          id.startsWith('@') ? id.slice(1) : pipeline.steps.find((s) => s.id === id)?.output,
        )
        .filter(
          (x): x is string =>
            Boolean(x) &&
            !(mode === 'preview' && x === pipeline.steps.find((s) => s.id === target)?.output),
        );
      await session.syncLogTables();
      await loadSessionData(session);
      set((s) => ({ dataVersion: s.dataVersion + 1, callsVersion: s.callsVersion + 1 }));
      void session.snapshotTables(graphOutputs);
      const r = outcome.run;
      if (r.status === 'blocked')
        get().toast('error', `Run blocked: ${outcome.blockedReasons[0] ?? 'see Run history'}`);
      else if (r.status === 'failed')
        get().toast(
          'error',
          `Run failed: ${outcome.steps.find((s) => s.error)?.error ?? 'a policy check failed'}`,
        );
      else if (r.status === 'cancelled') get().toast('info', 'Run cancelled.');
      else
        get().toast(
          'success',
          mode === 'preview'
            ? `Preview finished on a sample. Results are marked as preview.`
            : `Run finished: ${ran.length} step(s) ran.`,
        );
      if (target && r.status === 'ok') {
        const out = pipeline.steps.find((s) => s.id === target)?.output;
        if (out)
          set({
            previewDataset: mode === 'preview' ? `_rowtrace_preview_${out}` : out,
            bottomTab: 'data',
          });
      }
    } catch (e) {
      get().toast('error', errorMessage(e));
    } finally {
      set((s) => ({ run: { ...s.run, running: false }, abort: undefined }));
      await get().refreshPlan();
    }
  };

  return {
    ready: false,
    projects: [],
    session: null,
    project: null,
    doc: null,
    pipeline: null,
    yamlText: '',
    issues: [],
    plan: null,
    selected: null,
    bottomTab: 'data',
    previewDataset: null,
    lineageTarget: null,
    run: emptyRun(),
    lastOutcome: null,
    runs: [],
    dataVersion: 0,
    callsVersion: 0,
    toasts: [],
    settingsOpen: false,
    dataFiles: [],

    async init() {
      try {
        fs = await getFs();
        engine = new WasmEngine();
        const capabilities = await engine.capabilities;
        set({ fsKind: fs.kind, capabilities, ready: true, projects: await listProjects(fs) });
        const last = localStorage.getItem('rowtrace.lastProject');
        const hash = location.hash.replace(/^#\/?/, '');
        if (hash === 'demo') await get().openDemo();
        else if (last && get().projects.some((p) => p.id === last) && hash !== 'home')
          await get().openProject(last);
      } catch (e) {
        set({ bootError: errorMessage(e) });
      }
    },

    async refreshProjects() {
      if (fs) set({ projects: await listProjects(fs) });
    },

    async createProject(name) {
      const id = newProjectId();
      const now = new Date().toISOString();
      const doc: Pipeline = {
        version: 1,
        name: name.trim().replace(/\s+/g, '-').toLowerCase() || 'my-pipeline',
        datasets: {},
        steps: [],
        policies: {},
      };
      await fs!.write(`projects/${id}/pipeline.yaml`, serializePipeline(doc));
      await upsertProject(fs!, { id, name: doc.name, createdAt: now, updatedAt: now });
      await get().openProject(id);
    },

    async openProject(id) {
      const meta = (await listProjects(fs!)).find((p) => p.id === id);
      if (!meta) return;
      get().abort?.abort();
      await engine!.reset();
      const session = new ProjectSession(fs!, engine!, id);
      const text = (await session.readPipelineText()) ?? `version: 1\nname: ${meta.name}\n`;
      let doc: Pipeline;
      let yamlError: string | undefined;
      try {
        doc = parseYamlDocument(text) as Pipeline;
        doc.datasets ??= {};
        doc.steps ??= [];
        doc.policies ??= {};
      } catch (e) {
        doc = { version: 1, name: meta.name, datasets: {}, steps: [], policies: {} };
        yamlError = errorMessage(e);
      }
      localStorage.setItem('rowtrace.lastProject', id);
      set({
        session,
        project: meta,
        doc,
        yamlText: text,
        ...(yamlError ? { yamlError } : { yamlError: undefined }),
        selected: null,
        previewDataset: null,
        lineageTarget: null,
        run: emptyRun(),
        lastOutcome: null,
        plan: null,
        pipeline: null,
      });
      validateDoc(doc);
      const p = get().pipeline;
      if (p) await session.restoreTables(p);
      await session.syncLogTables().catch(() => undefined);
      await loadSessionData(session);
      await get().refreshPlan();
      const firstData = Object.keys(doc.datasets)[0];
      set((s) => ({
        dataVersion: s.dataVersion + 1,
        callsVersion: s.callsVersion + 1,
        previewDataset: firstData ?? null,
      }));
      if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    },

    closeProject() {
      get().abort?.abort();
      localStorage.removeItem('rowtrace.lastProject');
      set({ session: null, project: null, doc: null, pipeline: null, plan: null, selected: null });
      void get().refreshProjects();
    },

    async removeProject(id) {
      await deleteProject(fs!, id);
      if (get().project?.id === id) get().closeProject();
      await get().refreshProjects();
    },

    async openDemo() {
      const { loadDemoFiles } = await import('../lib/demo');
      const files = await loadDemoFiles();
      const existing = (await listProjects(fs!)).find(
        (p) => p.name === 'support-ticket-triage (demo)',
      );
      if (existing) await deleteProject(fs!, existing.id);
      const id = newProjectId();
      await writeProjectFiles(fs!, id, files);
      const now = new Date().toISOString();
      await upsertProject(fs!, {
        id,
        name: 'support-ticket-triage (demo)',
        createdAt: now,
        updatedAt: now,
      });
      await get().openProject(id);
      // The demo ships with a finished run and cached tables. If the parquet snapshots restored,
      // everything is already fresh; otherwise run once so rows come back from the cache.
      const plan = get().plan;
      if (plan && get().pipeline) {
        if (plan.steps.some((s) => s.status === 'stale')) await execute('full');
        set({ previewDataset: 'tickets_tagged', bottomTab: 'calls', selected: 'classify' });
      }
    },

    async importZip(file) {
      try {
        const files = readProjectZip(new Uint8Array(await file.arrayBuffer()));
        const id = newProjectId();
        await writeProjectFiles(fs!, id, files);
        let name = file.name.replace(/\.zip$/i, '');
        try {
          name = String(
            (
              parseYamlDocument(new TextDecoder().decode(files['pipeline.yaml']!)) as {
                name?: string;
              }
            ).name ?? name,
          );
        } catch {
          /* keep file name */
        }
        const now = new Date().toISOString();
        await upsertProject(fs!, { id, name, createdAt: now, updatedAt: now });
        await get().openProject(id);
        get().toast('success', `Imported ${name}`);
      } catch (e) {
        get().toast('error', `Could not import: ${errorMessage(e)}`);
      }
    },

    async exportZip(includeLog) {
      const { project, session, doc } = get();
      if (!project || !session || !doc) return;
      await session.writePipelineText(serializePipeline(doc));
      const bytes = await exportProjectZip(fs!, project.id, includeLog);
      download(bytes, `${doc.name}.zip`, 'application/zip');
    },

    async importDataFiles(files) {
      const { session, doc } = get();
      if (!session || !doc) return;
      const added: string[] = [];
      let next = doc;
      for (const f of files) {
        const format = inferFormat(f.name);
        if (!format) {
          get().toast('error', `${f.name}: only CSV, Parquet and JSON files are supported`);
          continue;
        }
        const path = await session.importDataFile(f.name, new Uint8Array(await f.arrayBuffer()));
        const existing = Object.entries(next.datasets).find(([, d]) => d.path === path);
        if (existing) {
          added.push(existing[0]);
          continue;
        }
        const names = new Set([
          ...Object.keys(next.datasets),
          ...(next.steps.map((s) => s.output).filter(Boolean) as string[]),
        ]);
        const name = datasetNameFor(f.name, names);
        next = {
          ...next,
          datasets: { ...next.datasets, [name]: { source: 'file', path, format } },
        };
        added.push(name);
      }
      get().updateDoc(() => next);
      set({ dataFiles: await session.dataFiles() });
      if (added.length) {
        get().toast('success', `Imported ${added.join(', ')}. Nothing left this browser.`);
        set({ selected: `@${added[0]}` });
        await execute('full', `@${added[0]}`);
        set({ previewDataset: added[0]!, bottomTab: 'data' });
      }
    },

    updateDoc(fn, opts) {
      const doc = get().doc;
      if (!doc) return;
      const next = fn(doc);
      set({
        doc: next,
        yamlText: serializePipeline(next),
        yamlError: undefined,
        ...(opts?.select ? { selected: opts.select } : {}),
      });
      validateDoc(next);
      scheduleSave();
    },

    setYamlText(text) {
      set({ yamlText: text });
      try {
        const parsed = parseYamlDocument(text) as Pipeline;
        if (!parsed || typeof parsed !== 'object')
          throw new Error('pipeline.yaml must be a mapping');
        parsed.datasets ??= {};
        parsed.steps ??= [];
        parsed.policies ??= {};
        set({ doc: parsed, yamlError: undefined });
        validateDoc(parsed);
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => void get().session?.writePipelineText(text), 400);
      } catch (e) {
        set({ yamlError: errorMessage(e) });
      }
    },

    select(id) {
      const doc = get().doc;
      set({ selected: id });
      if (id && doc) {
        const ds = id.startsWith('@')
          ? id.slice(1)
          : (doc.steps.find((s) => s.id === id)?.output ??
            doc.steps.find((s) => s.id === id)?.inputs?.[0]);
        if (ds) set({ previewDataset: ds });
      }
    },
    setBottomTab: (bottomTab) => set({ bottomTab }),
    showData: (previewDataset) => set({ previewDataset, bottomTab: 'data' }),
    showLineage: (dataset, column) =>
      set({ lineageTarget: { dataset, column }, bottomTab: 'lineage' }),

    runAll: () => execute('full'),
    runStep: (id) => execute('full', id),
    previewStep: (id) => execute('preview', id),
    cancelRun() {
      get().abort?.abort(new Error('cancelled'));
    },

    async approve(stepId, by, note) {
      const { doc, session } = get();
      if (!doc || !session) return;
      try {
        const step = doc.steps.find((s) => s.id === stepId) as LlmStep | undefined;
        if (!step) return;
        const next = approveInPipeline(
          doc,
          stepId,
          { by, ...(note ? { note } : {}) },
          session.registry,
        );
        await session.store.saveApprovalSnapshot(
          computeSignature(step, session.registry),
          governingSnapshot(step, session.registry),
        );
        get().updateDoc(() => next);
        get().toast('success', `Approved ${stepId}. The approval is recorded in pipeline.yaml.`);
      } catch (e) {
        get().toast('error', errorMessage(e));
      }
    },

    async refreshPlan() {
      const { session, pipeline } = get();
      if (!session || !pipeline) {
        set({ plan: null });
        return;
      }
      try {
        const plan = await planRun({
          pipeline,
          registry: session.registry,
          engine: session.engine,
          store: session.store,
          hashFile: session.hashFile,
        });
        set({ plan });
      } catch (e) {
        set({ plan: null });
        get().toast('error', errorMessage(e));
      }
    },

    async exportDataset(dataset, format) {
      const { session, pipeline } = get();
      if (!session) return;
      if (dataset.startsWith('_rowtrace_preview_')) {
        get().toast('error', 'Preview results cannot be exported. Approve the step and run it.');
        return;
      }
      const producer = pipeline?.steps.find((s) => s.output === dataset);
      if (
        producer &&
        producer.type === 'llm' &&
        pipeline &&
        approvalStatus(producer as StepSpec, session.registry).state !== 'approved'
      ) {
        get().toast(
          'error',
          `Export refused: ${producer.id} is a draft LLM step. Approve it first.`,
        );
        return;
      }
      const plan = get().plan;
      const planned = plan?.steps.find((s) => s.output === dataset);
      if (planned && planned.status !== 'fresh') {
        get().toast(
          'error',
          `Export refused: ${dataset} is ${planned.status}. Run the pipeline first.`,
        );
        return;
      }
      try {
        const bytes = await session.engine.exportTable(dataset, format);
        download(
          bytes,
          `${dataset}.${format}`,
          format === 'csv'
            ? 'text/csv'
            : format === 'json'
              ? 'application/json'
              : 'application/octet-stream',
        );
      } catch (e) {
        get().toast('error', errorMessage(e));
      }
    },

    async auditReport(runId, format) {
      const { session, pipeline } = get();
      if (!session || !pipeline) return;
      const run = (await session.listRuns()).find((r) => r.run_id === runId);
      if (!run) return;
      const report = buildAuditReport({
        pipeline,
        registry: session.registry,
        run,
        calls: await session.listCalls({ runId }),
        state: await session.store.loadRunState(),
      });
      if (format === 'json')
        download(
          new TextEncoder().encode(JSON.stringify(report, null, 2)),
          `audit-${runId}.json`,
          'application/json',
        );
      else {
        const html = renderAuditHtml(report);
        const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
        const w = window.open(url, '_blank');
        if (!w) download(new TextEncoder().encode(html), `audit-${runId}.html`, 'text/html');
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    },

    toast(kind, message) {
      const id = ++toastId;
      set((s) => ({ toasts: [...s.toasts, { id, kind, message }] }));
      setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 4500);
    },
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  };
});

export function isPreviewTable(name: string | null | undefined) {
  return Boolean(name?.startsWith('_rowtrace_preview_'));
}
