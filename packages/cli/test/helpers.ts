import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import {
  createDefaultRegistry,
  FileProjectStore,
  MemoryFileAdapter,
  parsePipeline,
  runPipeline,
  type Pipeline,
  type PluginRegistry,
  type RunOptions,
  type RtFetch,
} from '@rowtrace/core';
import { NodeEngine } from '../src/engine.js';

export interface TestProject {
  dir: string;
  engine: NodeEngine;
  registry: PluginRegistry;
  store: FileProjectStore;
  pipeline: Pipeline;
  setYaml(yaml: string): void;
  run(opts?: Partial<RunOptions>): ReturnType<typeof runPipeline>;
}

export function project(
  yaml: string,
  files: Record<string, string>,
  registry = createDefaultRegistry(),
): TestProject {
  const dir = mkdtempSync(join(tmpdir(), 'rowtrace-test-'));
  for (const [p, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), content);
  }
  const engine = new NodeEngine();
  const store = new FileProjectStore(new MemoryFileAdapter(), '.rowtrace');
  const parse = (y: string) => parsePipeline(y, registry);
  const t: TestProject = {
    dir,
    engine,
    registry,
    store,
    pipeline: parse(yaml),
    setYaml(y) {
      t.pipeline = parse(y);
    },
    run(opts = {}) {
      return runPipeline({
        pipeline: t.pipeline,
        registry,
        engine,
        store,
        resolveFile: async (p) => ({ kind: 'path', path: join(dir, p) }),
        hashFile: async (p) =>
          existsSync(join(dir, p))
            ? createHash('sha256')
                .update(readFileSync(join(dir, p)))
                .digest('hex')
            : undefined,
        writeArtifact: async (name, bytes) => {
          writeFileSync(join(dir, name), bytes);
          return name;
        },
        getApiKey: () => 'test-key',
        ...opts,
      });
    },
  };
  return t;
}

export interface MockCall {
  url: string;
  body: Record<string, unknown>;
  headers: Record<string, string>;
}

/** A fake provider endpoint. `respond` returns a JSON body (or a status code to fail with). */
export function mockFetch(
  respond: (
    body: Record<string, unknown>,
    n: number,
  ) => unknown | { status: number; body?: string },
) {
  const calls: MockCall[] = [];
  const fetch: RtFetch = async (url, init) => {
    const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>;
    calls.push({ url, body, headers: init?.headers ?? {} });
    const out = respond(body, calls.length);
    if (
      out &&
      typeof out === 'object' &&
      'status' in out &&
      typeof (out as { status: unknown }).status === 'number'
    ) {
      const o = out as { status: number; body?: string };
      return {
        ok: false,
        status: o.status,
        headers: { get: (h: string) => (h.toLowerCase() === 'retry-after' ? '0' : null) },
        text: async () => o.body ?? '{}',
      };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => JSON.stringify(out),
    };
  };
  return { fetch, calls };
}

/** Anthropic-shaped response carrying `text`. */
export function anthropicReply(text: string, usage = { input_tokens: 50, output_tokens: 10 }) {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text }],
    stop_reason: 'end_turn',
    usage,
  };
}
