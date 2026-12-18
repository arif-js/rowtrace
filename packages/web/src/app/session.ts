import { registerPlugins } from '../plugins';
import {
  CALL_COLUMNS,
  RUN_COLUMNS,
  FileProjectStore,
  buildGraph,
  createDefaultRegistry,
  type CallRecord,
  type FileFormat,
  type FileRef,
  type Pipeline,
  type PluginRegistry,
  type RunRecord,
} from '@rowtrace/core';
import type { BinaryFs } from '../storage/fs';
import { textAdapter } from '../storage/fs';
import { projectRoot } from '../storage/projects';
import type { WasmEngine } from '../worker/engine';

const dec = new TextDecoder();

async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Everything about one open project: files, engine tables, run state and call log. */
export class ProjectSession {
  readonly root: string;
  readonly store: FileProjectStore;
  readonly registry: PluginRegistry;
  private hashCache = new Map<string, string>();
  artifacts: { name: string; path: string; at: string }[] = [];

  constructor(
    readonly fs: BinaryFs,
    readonly engine: WasmEngine,
    readonly id: string,
  ) {
    this.root = projectRoot(id);
    this.store = new FileProjectStore(textAdapter(fs, this.root), '.rowtrace');
    this.registry = createDefaultRegistry();
    registerPlugins(this.registry);
  }

  async readPipelineText(): Promise<string | null> {
    const b = await this.fs.read(`${this.root}/pipeline.yaml`);
    return b ? dec.decode(b) : null;
  }

  async writePipelineText(text: string) {
    await this.fs.write(`${this.root}/pipeline.yaml`, text);
  }

  async dataFiles(): Promise<{ path: string; size: number }[]> {
    const prefix = `${this.root}/data/`;
    const out: { path: string; size: number }[] = [];
    for (const p of await this.fs.list(prefix)) {
      const b = await this.fs.read(p);
      out.push({ path: p.slice(this.root.length + 1), size: b?.length ?? 0 });
    }
    return out;
  }

  async importDataFile(name: string, bytes: Uint8Array): Promise<string> {
    const clean = name.replace(/[^A-Za-z0-9_.-]/g, '_');
    const path = `data/${clean}`;
    await this.fs.write(`${this.root}/${path}`, bytes);
    this.hashCache.delete(path);
    return path;
  }

  resolveFile = async (path: string): Promise<FileRef> => {
    const b = await this.fs.read(`${this.root}/${path}`);
    if (!b) throw new Error(`file ${path} is not in this project; import it from the sidebar`);
    return { kind: 'bytes', name: path.split('/').pop()!, bytes: b };
  };

  hashFile = async (path: string): Promise<string | undefined> => {
    const hit = this.hashCache.get(path);
    if (hit) return hit;
    const b = await this.fs.read(`${this.root}/${path}`);
    if (!b) return undefined;
    const h = await sha256Bytes(b);
    this.hashCache.set(path, h);
    return h;
  };

  writeArtifact = async (name: string, bytes: Uint8Array, _format: FileFormat): Promise<string> => {
    const path = `exports/${name.replace(/[^A-Za-z0-9_.-]/g, '_')}`;
    await this.fs.write(`${this.root}/${path}`, bytes);
    this.artifacts = [
      { name, path, at: new Date().toISOString() },
      ...this.artifacts.filter((a) => a.path !== path),
    ];
    return path;
  };

  async readArtifact(path: string) {
    return this.fs.read(`${this.root}/${path}`);
  }

  async listArtifacts() {
    const prefix = `${this.root}/exports/`;
    return (await this.fs.list(prefix)).map((p) => p.slice(this.root.length + 1));
  }

  /** Saves output tables as Parquet so a reload does not need to recompute them. */
  async snapshotTables(datasets: string[]) {
    const caps = await this.engine.capabilities;
    if (!caps.parquet) return;
    for (const ds of datasets) {
      try {
        if (!(await this.engine.tableExists(ds))) continue;
        const bytes = await this.engine.exportTable(ds, 'parquet');
        await this.fs.write(`${this.root}/tables/${ds}.parquet`, bytes);
      } catch {
        /* snapshots are an optimisation */
      }
    }
  }

  /** Loads saved table snapshots for outputs the run state says are up to date. */
  async restoreTables(pipeline: Pipeline) {
    const caps = await this.engine.capabilities;
    const state = await this.store.loadRunState();
    const graph = buildGraph(pipeline);
    for (const node of graph.nodes.values()) {
      const st = state.steps[node.id];
      if (!node.output || !st || st.status !== 'done') continue;
      if (await this.engine.tableExists(node.output)) continue;
      const bytes = caps.parquet
        ? await this.fs.read(`${this.root}/tables/${node.output}.parquet`)
        : null;
      if (bytes) {
        try {
          await this.engine.registerFile(
            node.output,
            { kind: 'bytes', name: `${node.output}.parquet`, bytes },
            'parquet',
          );
          continue;
        } catch {
          /* fall through */
        }
      }
      // Sources are cheap to reload from the data file.
      if (node.step.type === 'source' && typeof node.step.path === 'string') {
        try {
          const ds = node.step as unknown as {
            path: string;
            format?: FileFormat;
            options?: Record<string, unknown>;
          };
          const fmt =
            ds.format ??
            (ds.path.endsWith('.parquet') ? 'parquet' : ds.path.endsWith('.json') ? 'json' : 'csv');
          await this.engine.registerFile(
            node.output,
            await this.resolveFile(ds.path),
            fmt,
            ds.options,
          );
        } catch {
          /* planner will report it */
        }
      }
    }
  }

  /** Mirrors the call log and runs into DuckDB tables (_rowtrace_calls, _rowtrace_runs). */
  async syncLogTables() {
    const calls = await this.store.listCalls();
    const runs = await this.store.listRuns();
    await this.engine.writeRows(
      '_rowtrace_calls',
      CALL_COLUMNS,
      calls as unknown as Record<string, unknown>[],
      'create',
    );
    await this.engine.writeRows(
      '_rowtrace_runs',
      RUN_COLUMNS,
      runs.map((r) => ({ ...r, steps_run: JSON.stringify(r.steps_run) })) as unknown as Record<
        string,
        unknown
      >[],
      'create',
    );
  }

  listCalls(filter?: { runId?: string; stepId?: string }): Promise<CallRecord[]> {
    return this.store.listCalls(filter);
  }

  listRuns(): Promise<RunRecord[]> {
    return this.store.listRuns();
  }
}
