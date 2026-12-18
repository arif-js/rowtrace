import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import {
  createDefaultRegistry,
  FileProjectStore,
  parsePipeline,
  type Pipeline,
  type PluginRegistry,
  type RunOptions,
} from '@rowtrace/core';
import { NodeEngine } from './engine.js';
import { hashFile, NodeFileAdapter } from './node-fs.js';

export interface CliEnv {
  env: Record<string, string | undefined>;
  fetch?: RunOptions['fetch'];
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  cwd: string;
}

/** Provider credentials and settings come from environment variables only. */
export function envKeys(env: CliEnv['env']) {
  const keys: Record<string, string | undefined> = {
    anthropic: env.ANTHROPIC_API_KEY,
    openai: env.OPENAI_API_KEY,
    'openai-compatible': env.ROWTRACE_OPENAI_COMPATIBLE_API_KEY,
  };
  const config: Record<string, Record<string, unknown>> = {
    anthropic: env.ROWTRACE_ANTHROPIC_BASE_URL ? { base_url: env.ROWTRACE_ANTHROPIC_BASE_URL } : {},
    openai: env.ROWTRACE_OPENAI_BASE_URL ? { base_url: env.ROWTRACE_OPENAI_BASE_URL } : {},
    'openai-compatible': env.ROWTRACE_OPENAI_COMPATIBLE_BASE_URL
      ? { base_url: env.ROWTRACE_OPENAI_COMPATIBLE_BASE_URL }
      : {},
  };
  return {
    getApiKey: (p: string) => keys[p] || undefined,
    getProviderConfig: (p: string) => config[p] ?? {},
  };
}

/** Extra readable directories from ROWTRACE_ALLOWED_DIRS (comma or platform path delimiter separated). */
export function allowedDirs(env: CliEnv['env']): string[] {
  return (env.ROWTRACE_ALLOWED_DIRS ?? '')
    .split(new RegExp(`[,${delimiter === ';' ? ';' : ':'}]`))
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => resolve(d));
}

export class CliProject {
  readonly root: string;
  readonly pipelinePath: string;
  readonly stateDir: string;
  readonly registry: PluginRegistry;
  readonly store: FileProjectStore;
  private _engine: NodeEngine | null = null;
  pipeline!: Pipeline;
  text!: string;
  /** Directories outside the project that SQL and sources may read (ROWTRACE_ALLOWED_DIRS). */
  extraDirs: string[] = [];

  static locate(pipelineFile: string | undefined, cwd: string): string {
    let p = resolve(cwd, pipelineFile ?? 'pipeline.yaml');
    if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'pipeline.yaml');
    if (!existsSync(p)) throw new Error(`pipeline file not found: ${p}`);
    return p;
  }

  constructor(pipelineFile: string | undefined, cwd: string, registry = createDefaultRegistry()) {
    const p = CliProject.locate(pipelineFile, cwd);
    this.pipelinePath = p;
    this.root = dirname(p);
    this.stateDir = join(this.root, '.rowtrace');
    this.registry = registry;
    this.store = new FileProjectStore(new NodeFileAdapter(this.root), '.rowtrace');
    this.reload();
  }

  reload() {
    this.text = readFileSync(this.pipelinePath, 'utf8');
    this.pipeline = parsePipeline(this.text, this.registry);
  }

  /** Persistent DuckDB file so results stay fresh between invocations. */
  get engine(): NodeEngine {
    if (!this._engine) {
      this.ensureStateDir();
      this._engine = new NodeEngine(join(this.stateDir, 'tables.duckdb'), {
        allowedDirectories: [this.root, ...this.extraDirs],
      });
    }
    return this._engine;
  }

  ensureStateDir() {
    if (!existsSync(this.stateDir)) mkdirSync(this.stateDir, { recursive: true });
    const gi = join(this.stateDir, '.gitignore');
    // Run state, the call log and the cache stay out of git unless you choose otherwise.
    if (!existsSync(gi)) writeFileSync(gi, '*\n');
  }

  resolvePath(p: string) {
    return isAbsolute(p) ? p : join(this.root, p);
  }

  runOptions(env: CliEnv, outDir: string): Omit<RunOptions, 'mode' | 'target'> {
    const keys = envKeys(env.env);
    return {
      pipeline: this.pipeline,
      registry: this.registry,
      engine: this.engine,
      store: this.store,
      resolveFile: async (p) => ({ kind: 'path', path: this.resolvePath(p) }),
      hashFile: (p) => hashFile(this.resolvePath(p)),
      writeArtifact: async (name, bytes) => {
        const target = join(outDir, name);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, bytes);
        return target;
      },
      ...keys,
      ...(env.fetch ? { fetch: env.fetch } : {}),
    };
  }

  async close() {
    await this._engine?.close();
    this._engine = null;
  }
}
