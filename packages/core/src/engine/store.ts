import type { CachedCall, CallCache, CallRecord, RunRecord } from '../audit/types.js';
import { emptyRunState, type RunState } from '../planner/state.js';

/** Minimal text file access. Web: OPFS or IndexedDB. CLI: the .rowtrace/ folder. */
export interface FileAdapter {
  readText(path: string): Promise<string | null>;
  writeText(path: string, text: string): Promise<void>;
  appendText(path: string, text: string): Promise<void>;
  remove(path: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}

export class MemoryFileAdapter implements FileAdapter {
  readonly files = new Map<string, string>();
  async readText(path: string) {
    return this.files.get(path) ?? null;
  }
  async writeText(path: string, text: string) {
    this.files.set(path, text);
  }
  async appendText(path: string, text: string) {
    this.files.set(path, (this.files.get(path) ?? '') + text);
  }
  async remove(path: string) {
    this.files.delete(path);
  }
  async list(prefix: string) {
    return [...this.files.keys()].filter((k) => k.startsWith(prefix));
  }
}

export interface ProjectStore {
  cache: CallCache;
  loadRunState(): Promise<RunState>;
  saveRunState(state: RunState): Promise<void>;
  appendCalls(records: CallRecord[]): Promise<void>;
  listCalls(filter?: { runId?: string; stepId?: string }): Promise<CallRecord[]>;
  saveRun(run: RunRecord): Promise<void>;
  listRuns(): Promise<RunRecord[]>;
  saveApprovalSnapshot(signature: string, snapshot: Record<string, unknown>): Promise<void>;
  loadApprovalSnapshot(signature: string): Promise<Record<string, unknown> | null>;
}

function parseJsonl<T>(text: string | null): T[] {
  if (!text) return [];
  const out: T[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as T);
    } catch {
      /* skip a torn trailing line */
    }
  }
  return out;
}

class FileCallCache implements CallCache {
  private map: Map<string, CachedCall> | null = null;
  constructor(
    private readonly fs: FileAdapter,
    private readonly path: string,
  ) {}
  private async load() {
    if (!this.map) {
      this.map = new Map();
      for (const e of parseJsonl<{ key: string; value: CachedCall }>(
        await this.fs.readText(this.path),
      ))
        this.map.set(e.key, e.value);
    }
    return this.map;
  }
  async get(key: string) {
    return (await this.load()).get(key);
  }
  async set(key: string, value: CachedCall) {
    (await this.load()).set(key, value);
    await this.fs.appendText(this.path, JSON.stringify({ key, value }) + '\n');
  }
  async size() {
    return (await this.load()).size;
  }
}

/**
 * Project state stored as plain files: run state (JSON), call log, runs and the row cache
 * (JSON lines, append only) and approval snapshots. Shared by the web app and the CLI.
 */
export class FileProjectStore implements ProjectStore {
  readonly cache: FileCallCache;
  private calls: CallRecord[] | null = null;

  constructor(
    readonly fs: FileAdapter,
    readonly root = '',
  ) {
    this.cache = new FileCallCache(fs, this.p('cache.jsonl'));
  }

  private p(name: string) {
    return this.root ? `${this.root.replace(/\/$/, '')}/${name}` : name;
  }

  async loadRunState(): Promise<RunState> {
    const text = await this.fs.readText(this.p('state.json'));
    if (!text) return emptyRunState();
    try {
      const s = JSON.parse(text) as RunState;
      return s && s.version === 1 && s.steps ? s : emptyRunState();
    } catch {
      return emptyRunState();
    }
  }
  async saveRunState(state: RunState) {
    await this.fs.writeText(this.p('state.json'), JSON.stringify(state, null, 2));
  }
  async appendCalls(records: CallRecord[]) {
    if (!records.length) return;
    if (this.calls) this.calls.push(...records);
    await this.fs.appendText(
      this.p('calls.jsonl'),
      records.map((r) => JSON.stringify(r)).join('\n') + '\n',
    );
  }
  async listCalls(filter: { runId?: string; stepId?: string } = {}) {
    if (!this.calls)
      this.calls = parseJsonl<CallRecord>(await this.fs.readText(this.p('calls.jsonl')));
    return this.calls.filter(
      (c) =>
        (!filter.runId || c.run_id === filter.runId) &&
        (!filter.stepId || c.step_id === filter.stepId),
    );
  }
  async saveRun(run: RunRecord) {
    await this.fs.appendText(this.p('runs.jsonl'), JSON.stringify(run) + '\n');
  }
  async listRuns() {
    return parseJsonl<RunRecord>(await this.fs.readText(this.p('runs.jsonl')));
  }
  async saveApprovalSnapshot(signature: string, snapshot: Record<string, unknown>) {
    await this.fs.writeText(
      this.p(`approvals/${signature.replace(':', '_')}.json`),
      JSON.stringify(snapshot, null, 2),
    );
  }
  async loadApprovalSnapshot(signature: string) {
    const t = await this.fs.readText(this.p(`approvals/${signature.replace(':', '_')}.json`));
    return t ? (JSON.parse(t) as Record<string, unknown>) : null;
  }
}
