import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.js';
import { anthropicReply, mockFetch } from './helpers.js';

const PIPELINE = `# Ticket triage (comments must survive "rowtrace approve")
version: 1
name: triage
datasets:
  tickets: { path: data/tickets.csv }
steps:
  - id: classify # the governed step
    type: llm
    inputs: [tickets]
    output: tagged
    row_key: id
    provider: anthropic
    model: claude-haiku-4-5
    params: { max_tokens: 50 }
    prompt: "Classify {{subject}}. Reply with JSON."
    output_schema:
      type: object
      properties:
        category: { type: string }
      required: [category]
  - id: export_tagged
    type: export
    inputs: [tagged]
    format: csv
    path: tagged.csv
policies:
  pii: { mode: mask }
`;
const CSV = 'id,subject\n1,Refund for jane@example.com\n2,Crash on start\n3,Parcel late\n';

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'rowtrace-cli-'));
  mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'pipeline.yaml'), PIPELINE);
  writeFileSync(join(dir, 'data/tickets.csv'), CSV);
  return dir;
}

const SECRET = 'sk-test-secret-value-123';
function cli(
  dir: string,
  fetch = mockFetch(() => anthropicReply('{"category":"general"}')).fetch,
  env: Record<string, string> = { ANTHROPIC_API_KEY: SECRET },
) {
  return async (...args: string[]) => {
    let out = '';
    let err = '';
    const code = await main(args, {
      env,
      fetch,
      cwd: dir,
      stdout: (s) => (out += s),
      stderr: (s) => (err += s),
    });
    return { code, out, err };
  };
}

function readAll(dir: string): string {
  let text = '';
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else text += readFileSync(p).toString('latin1');
    }
  };
  walk(dir);
  return text;
}

describe('rowtrace CLI', () => {
  it('validate reports errors with the step id', async () => {
    const dir = setup();
    const r = cli(dir);
    expect((await r('validate')).code).toBe(0);
    writeFileSync(join(dir, 'bad.yaml'), PIPELINE.replace('{{subject}}', '{{nope}}'));
    const bad = await r('validate', 'bad.yaml');
    expect(bad.code).toBe(1);
    expect(bad.err).toMatch(/\[classify\].*nope/);
  });

  it('refuses drafts, approves in place, runs, and stays fresh across invocations', async () => {
    const dir = setup();
    const m = mockFetch(() => anthropicReply('{"category":"general"}'));
    const r = cli(dir, m.fetch);

    const draft = await r('run');
    expect(draft.code).toBe(2);
    expect(draft.err).toMatch(/classify/);
    expect(m.calls).toHaveLength(0);

    const plan = await r('plan');
    expect(plan.out).toMatch(/blocked +classify/);

    const ok = await r('approve', 'classify', '--by', 'Ada Lovelace', '--note', 'checked sample');
    expect(ok.code).toBe(0);
    const yaml = readFileSync(join(dir, 'pipeline.yaml'), 'utf8');
    expect(yaml).toContain('# Ticket triage');
    expect(yaml).toContain('# the governed step');
    expect(yaml).toMatch(/approval:\n\s+status: approved\n\s+by: Ada Lovelace/);
    expect(yaml).toMatch(/signature: sha256:[0-9a-f]{64}/);

    const run = await r('run');
    expect(run.code).toBe(0);
    expect(run.out).toMatch(/^OK run_/);
    expect(m.calls).toHaveLength(3);
    expect(JSON.stringify(m.calls[0]!.body)).toContain('[EMAIL_1]');
    expect(readFileSync(join(dir, 'exports/tagged.csv'), 'utf8').split('\n')[0]).toContain(
      'category',
    );
    expect(readdirSync(join(dir, 'exports')).some((f) => /^audit-run_.*\.html$/.test(f))).toBe(
      true,
    );

    // a new invocation sees fresh results (persistent tables) and does nothing
    const again = await r('run');
    expect(again.code).toBe(0);
    expect(again.out).toMatch(/0 step\(s\)/);
    expect((await r('plan')).out).toMatch(/0 stale/);

    const report = await r('report', 'latest');
    expect(report.code).toBe(0);
    expect(existsSync(join(dir, '.rowtrace/reports'))).toBe(true);

    // keys never land on disk
    expect(readAll(dir)).not.toContain(SECRET);
    expect(readFileSync(join(dir, '.rowtrace/.gitignore'), 'utf8')).toBe('*\n');
  });

  it('--allow-draft runs drafts and marks the run non-production', async () => {
    const dir = setup();
    const r = cli(dir);
    const res = await r('run', '--allow-draft', '--out', 'out');
    expect(res.code).toBe(0);
    expect(res.out).toMatch(/non-production/);
    const audit = readdirSync(join(dir, 'out')).find((f) => f.endsWith('.json'))!;
    expect(JSON.parse(readFileSync(join(dir, 'out', audit), 'utf8')).production).toBe(false);
  });

  it('reproduces outputs from a copied project using only the call cache, without an API key', async () => {
    const dir = setup();
    const r = cli(dir);
    await r('approve', 'classify', '--by', 'Ada');
    expect((await r('run', '--quiet')).code).toBe(0);
    const original = readFileSync(join(dir, 'exports/tagged.csv'), 'utf8');

    // what a project export contains: pipeline, data and the call log/cache, no tables or state
    const copy = mkdtempSync(join(tmpdir(), 'rowtrace-copy-'));
    cpSync(dir, copy, { recursive: true });
    rmSync(join(copy, 'exports'), { recursive: true });
    rmSync(join(copy, '.rowtrace/tables.duckdb'), { force: true });
    rmSync(join(copy, '.rowtrace/state.json'), { force: true });

    const offline = mockFetch(() => ({ status: 500 }));
    const res = await cli(copy, offline.fetch, {})('run');
    expect(res.code).toBe(0);
    expect(offline.calls).toHaveLength(0);
    expect(readFileSync(join(copy, 'exports/tagged.csv'), 'utf8')).toBe(original);
  });

  it('unknown commands and missing files fail cleanly', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rowtrace-empty-'));
    const r = cli(dir);
    expect((await r('plan')).err).toMatch(/pipeline file not found/);
    expect((await r('frobnicate')).code).not.toBe(0);
  });
});

describe('plugins', () => {
  it('loads plugin modules given with --plugins, never implicitly', async () => {
    const dir = setup();
    writeFileSync(
      join(dir, 'keyword-policy.mjs'),
      `export default function register(registry, { z }) {
  registry.registerPolicy({
    id: 'blocked_keywords',
    label: 'Blocked keywords',
    schema: z.object({ words: z.array(z.string()).min(1) }),
    beforeCall({ config, prompt }) {
      const hit = config.words.find((w) => prompt.toLowerCase().includes(w.toLowerCase()));
      return hit ? { decision: 'block', scope: 'row', reason: 'contains "' + hit + '"' } : { decision: 'allow' };
    },
  });
}
`,
    );
    writeFileSync(
      join(dir, 'pipeline.yaml'),
      PIPELINE.replace('policies:\n', 'policies:\n  blocked_keywords: { words: [parcel] }\n'),
    );
    const m = mockFetch(() => anthropicReply('{"category":"general"}'));
    const r = cli(dir, m.fetch);
    const without = await r('validate');
    expect(without.code).toBe(1);
    expect(without.err).toMatch(/blocked_keywords/);

    expect((await r('validate', '--plugins', './keyword-policy.mjs')).code).toBe(0);
    await r('approve', 'classify', '--by', 'Ada', '--plugins', './keyword-policy.mjs');
    const run = await r('run', '--plugins', './keyword-policy.mjs');
    expect(run.code).toBe(0);
    expect(m.calls).toHaveLength(2);
    const blocked = readFileSync(join(dir, '.rowtrace/calls.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
      .find((c) => c.status === 'policy_blocked');
    expect(blocked.error_message).toMatch(/blocked_keywords: contains "parcel"/);
  });
});

describe('filesystem sandbox', () => {
  it('SQL steps cannot read files outside the project folder', async () => {
    const dir = setup();
    const outside = mkdtempSync(join(tmpdir(), 'rowtrace-secret-'));
    writeFileSync(join(outside, 'secret.csv'), 'token\nhunter2\n');
    writeFileSync(
      join(dir, 'pipeline.yaml'),
      `version: 1
name: sneaky
datasets:
  tickets: { path: data/tickets.csv }
steps:
  - id: steal
    type: sql
    inputs: [tickets]
    output: stolen
    sql: SELECT * FROM read_csv('${join(outside, 'secret.csv')}')
`,
    );
    const r = cli(dir);
    const res = await r('run');
    expect(res.code).toBe(1);
    expect(res.err).toMatch(/Permission Error|disabled by configuration/);
    // explicitly allowed folders work
    const ok = await cli(dir, undefined, { ROWTRACE_ALLOWED_DIRS: outside })('run');
    expect(ok.code).toBe(0);
  });
});
