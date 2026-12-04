import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  approveStep,
  computeSignature,
  getColumnLineage,
  serializePipeline,
  type LlmStep,
  type RunEvent,
} from '@rowtrace/core';
import { anthropicReply, mockFetch, project, type TestProject } from './helpers.js';

const TICKETS = [
  'id,subject,body',
  '1,Refund please,I was charged twice for my order',
  '2,App crashes,The app crashes when I open settings',
  '3,Where is my parcel,My parcel has not arrived after two weeks',
  '4,Login issue,I cannot log into my account at all today',
].join('\n');

const YAML = `version: 1
name: llm-test
datasets:
  tickets: { path: data/tickets.csv }
steps:
  - id: classify
    type: llm
    inputs: [tickets]
    output: tagged
    row_key: id
    provider: anthropic
    model: claude-haiku-4-5
    params: { max_tokens: 100 }
    prompt: |
      Classify: {{subject}} / {{body}}
    output_schema:
      type: object
      properties:
        category: { type: string, enum: [billing, bug, shipping, account, other] }
        urgency: { type: integer }
      required: [category, urgency]
    batch_size: 2
  - id: counts
    type: sql
    inputs: [tagged]
    output: counts
    sql: SELECT category, count(*) AS n FROM tagged GROUP BY category ORDER BY category
`;

const CATS: Record<string, string> = {
  Refund: 'billing',
  App: 'bug',
  Where: 'shipping',
  Login: 'account',
};
const classify = (body: Record<string, unknown>) => {
  const text = JSON.stringify(body.messages);
  const cat = Object.entries(CATS).find(([k]) => text.includes(k))?.[1] ?? 'other';
  return anthropicReply(JSON.stringify({ category: cat, urgency: 3 }));
};
const mentions = (word: string) => (c: { body: Record<string, unknown> }) =>
  JSON.stringify(c.body.messages).includes(word);

function approved(p: TestProject) {
  p.pipeline = approveStep(p.pipeline, 'classify', { by: 'Tester' }, p.registry);
}

let current: TestProject | null = null;
afterEach(async () => {
  await current?.engine.close();
  current = null;
});
const setup = () => (current = project(YAML, { 'data/tickets.csv': TICKETS }));

describe('LLM step', () => {
  it('calls the provider once per row with structured output and logs every call', async () => {
    const p = setup();
    approved(p);
    const m = mockFetch(classify);
    const out = await p.run({ fetch: m.fetch });
    expect(out.run.status).toBe('ok');
    expect(m.calls).toHaveLength(4);
    const first = m.calls[0]!;
    expect(first.url).toBe('https://api.anthropic.com/v1/messages');
    expect(first.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(first.headers['x-api-key']).toBe('test-key');
    expect((first.body.output_config as { format: { type: string } }).format.type).toBe(
      'json_schema',
    );
    expect(first.body.messages).toEqual([
      { role: 'user', content: 'Classify: Refund please / I was charged twice for my order\n' },
    ]);

    const rows = await p.engine.readRows('tagged');
    expect(rows.map((r) => r.category)).toEqual(['billing', 'bug', 'shipping', 'account']);
    expect(rows.every((r) => r.classify_status === 'ok')).toBe(true);
    expect((await p.engine.readRows('counts')).length).toBe(4);

    const calls = await p.store.listCalls();
    expect(calls).toHaveLength(4);
    expect(calls[0]).toMatchObject({
      status: 'ok',
      row_key: '1',
      model: 'claude-haiku-4-5',
      input_tokens: 50,
      output_tokens: 10,
    });
    expect(calls[0]!.cost_usd).toBeCloseTo((50 * 1 + 10 * 5) / 1e6, 12);
    // the API key never appears in logs
    expect(JSON.stringify(calls)).not.toContain('test-key');
  });

  it('links LLM output columns to the prompt placeholders and the step signature', async () => {
    const p = setup();
    approved(p);
    await p.run({ fetch: mockFetch(classify).fetch });
    const g = await getColumnLineage(
      { pipeline: p.pipeline, registry: p.registry, engine: p.engine },
      'counts',
      'category',
    );
    const node = g.nodes['tagged.category']!;
    expect(node.kind).toBe('llm');
    const step = p.pipeline.steps.find((s) => s.id === 'classify') as LlmStep;
    expect(node.signature).toBe(computeSignature(step, p.registry));
    const from = g.edges
      .filter((e) => e.to === 'tagged.category')
      .map((e) => e.from)
      .sort();
    expect(from).toEqual(['tickets.body', 'tickets.subject']);
    // pass-through columns keep their direct lineage
    const id = await getColumnLineage(
      { pipeline: p.pipeline, registry: p.registry, engine: p.engine },
      'tagged',
      'id',
    );
    expect(id.edges.map((e) => e.from)).toContain('tickets.id');
  });

  it('reruns hit the row cache, and only changed rows are called again', async () => {
    const p = setup();
    approved(p);
    const m = mockFetch(classify);
    await p.run({ fetch: m.fetch });
    expect(m.calls).toHaveLength(4);

    // nothing changed: nothing is stale
    const again = await p.run({ fetch: m.fetch });
    expect(again.steps).toHaveLength(0);

    // change one row: the step reruns but only that row is sent
    writeFileSync(join(p.dir, 'data/tickets.csv'), TICKETS.replace('two weeks', 'three weeks'));
    const events: RunEvent[] = [];
    const third = await p.run({ fetch: m.fetch, onEvent: (e) => events.push(e) });
    expect(third.run.status).toBe('ok');
    expect(m.calls).toHaveLength(5);
    const totals = JSON.parse(third.run.totals_json);
    expect(totals.cache_hits).toBe(3);
    expect(totals.llm_calls).toBe(1);
    expect(events.some((e) => e.type === 'step_progress')).toBe(true);
  });

  it('works without an API key when every row is cached', async () => {
    const p = setup();
    approved(p);
    const m = mockFetch(classify);
    await p.run({ fetch: m.fetch });
    await p.engine.dropTable('tagged');
    const out = await p.run({ fetch: m.fetch, getApiKey: () => undefined });
    expect(out.run.status).toBe('ok');
    expect(m.calls).toHaveLength(4);
  });

  it('fails clearly without an API key when a call is needed', async () => {
    const p = setup();
    approved(p);
    const out = await p.run({ fetch: mockFetch(classify).fetch, getApiKey: () => undefined });
    expect(out.run.status).toBe('failed');
    expect(out.steps.find((s) => s.id === 'classify')?.error).toMatch(/no API key for Anthropic/);
  });

  it('retries once on invalid JSON, then marks the row failed', async () => {
    const p = setup();
    approved(p);
    let appCalls = 0;
    const m = mockFetch((body) => {
      const text = JSON.stringify(body.messages);
      if (text.includes('Refund')) return anthropicReply('not json at all');
      if (text.includes('App') && appCalls++ === 0) return anthropicReply('{"category": "bug"}');
      return classify(body);
    });
    const out = await p.run({ fetch: m.fetch });
    const rows = await p.engine.readRows('tagged');
    expect(rows[0]).toMatchObject({ classify_status: 'invalid_json', category: null });
    // schema mismatch on the first try, fixed by the single retry
    expect(rows[1]).toMatchObject({ classify_status: 'ok', category: 'bug' });
    const refund = (await p.store.listCalls()).find((c) => c.row_key === '1')!;
    expect(refund.status).toBe('invalid_json');
    expect(refund.error_message).toBeTruthy();
    expect(m.calls.filter(mentions('Refund'))).toHaveLength(2);
    expect(JSON.parse(out.run.totals_json).failures).toBe(1);
  });

  it('retries on 429 and 5xx, and logs persistent errors', async () => {
    const p = setup();
    approved(p);
    let seen429 = false;
    const m = mockFetch((body) => {
      const text = JSON.stringify(body.messages);
      if (text.includes('Refund') && !seen429) {
        seen429 = true;
        return { status: 429, body: '{"error":{"message":"rate limited"}}' };
      }
      if (text.includes('Login')) return { status: 500, body: '{"error":{"message":"boom"}}' };
      return classify(body);
    });
    await p.run({ fetch: m.fetch });
    const calls = await p.store.listCalls();
    expect(calls.find((c) => c.row_key === '1')?.status).toBe('ok');
    const login = calls.find((c) => c.row_key === '4')!;
    expect(login.status).toBe('error');
    expect(login.error_message).toMatch(/500|boom/);
    expect(m.calls.filter(mentions('Login'))).toHaveLength(5);
  });

  it('previews draft steps on a sample that never flows downstream, and the full run reuses it', async () => {
    const p = setup();
    const m = mockFetch(classify);
    const preview = await p.run({
      fetch: m.fetch,
      mode: 'preview',
      target: 'classify',
      sampleSize: 2,
    });
    expect(preview.run.status).toBe('ok');
    expect(preview.run.mode).toBe('preview');
    expect(m.calls).toHaveLength(2);
    expect(await p.engine.rowCount('_rowtrace_preview_tagged')).toBe(2);
    expect(await p.engine.tableExists('tagged')).toBe(false);
    expect(await p.engine.tableExists('counts')).toBe(false);
    expect((await p.store.listCalls()).every((c) => c.mode === 'preview')).toBe(true);

    // a full run refuses the draft
    const refused = await p.run({ fetch: m.fetch });
    expect(refused.run.status).toBe('blocked');
    expect(refused.blockedReasons.join(' ')).toMatch(/classify/);
    expect(m.calls).toHaveLength(2);

    // after approval only the rows that were not previewed are called
    approved(p);
    const full = await p.run({ fetch: m.fetch });
    expect(full.run.status).toBe('ok');
    expect(m.calls).toHaveLength(4);
    expect(JSON.parse(full.run.totals_json).cache_hits).toBe(2);
  });

  it('editing the prompt makes the step a draft and invalidates the cache', async () => {
    const p = setup();
    approved(p);
    const m = mockFetch(classify);
    await p.run({ fetch: m.fetch });
    p.setYaml(
      serializePipeline(p.pipeline).replace('Classify: {{subject}}', 'Classify this: {{subject}}'),
    );
    expect((await p.run({ fetch: m.fetch })).run.status).toBe('blocked');
    approved(p);
    await p.run({ fetch: m.fetch });
    expect(m.calls).toHaveLength(8);
  });

  it('reports unknown model prices as unknown, not zero', async () => {
    const p = setup();
    p.setYaml(serializePipeline(p.pipeline).replace('claude-haiku-4-5', 'my-local-model'));
    approved(p);
    const out = await p.run({ fetch: mockFetch(classify).fetch });
    const calls = await p.store.listCalls();
    expect(calls.every((c) => c.cost_usd === null)).toBe(true);
    expect(JSON.parse(out.run.totals_json).cost_unknown_calls).toBe(4);
  });

  it('plain text output goes into output_column', async () => {
    current = project(
      `version: 1
name: text
datasets:
  tickets: { path: t.csv }
steps:
  - id: summarize
    type: llm
    inputs: [tickets]
    output: summaries
    provider: openai
    model: gpt-4o-mini
    prompt: "Summarize {{body}}"
    output_column: summary
`,
      { 't.csv': TICKETS },
    );
    const p = current;
    p.pipeline = approveStep(p.pipeline, 'summarize', { by: 'T' }, p.registry);
    const m = mockFetch(() => ({
      choices: [{ message: { content: 'short' } }],
      usage: { prompt_tokens: 5, completion_tokens: 1 },
    }));
    await p.run({ fetch: m.fetch });
    expect(m.calls[0]!.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(m.calls[0]!.headers.authorization).toBe('Bearer test-key');
    const rows = await p.engine.readRows('summaries');
    expect(rows.map((r) => r.summary)).toEqual(['short', 'short', 'short', 'short']);
    // without row_key, rows are keyed by a content hash
    expect((await p.store.listCalls())[0]!.row_key).toMatch(/^[0-9a-f]{12,}/);
  });
});
