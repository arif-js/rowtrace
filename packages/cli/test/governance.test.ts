import { afterEach, describe, expect, it } from 'vitest';
import {
  approveStep,
  buildAuditReport,
  createDefaultRegistry,
  type PolicyDefinition,
  z,
} from '@rowtrace/core';
import { anthropicReply, mockFetch, project, type TestProject } from './helpers.js';

const CSV = [
  'id,body',
  '1,Contact me at jane.doe@example.com or +1 415 555 0134',
  '2,My card 4111 1111 1111 1111 was charged twice',
  '3,Nothing sensitive here at all',
].join('\n');

const yaml = (policies: string, model = 'claude-haiku-4-5') => `version: 1
name: gov
datasets:
  msgs: { path: m.csv }
steps:
  - id: tag
    type: llm
    inputs: [msgs]
    output: tagged
    row_key: id
    provider: anthropic
    model: ${model}
    params: { max_tokens: 50 }
    prompt: "Tag: {{body}}"
    output_column: tag
  - id: out
    type: export
    inputs: [tagged]
    format: csv
    path: tagged.csv
policies:
${policies}
`;

let current: TestProject | null = null;
afterEach(async () => {
  await current?.engine.close();
  current = null;
});
function setup(
  policies: string,
  opts: {
    model?: string;
    approve?: boolean;
    registry?: ReturnType<typeof createDefaultRegistry>;
  } = {},
) {
  current = project(yaml(policies, opts.model), { 'm.csv': CSV }, opts.registry);
  if (opts.approve !== false)
    current.pipeline = approveStep(current.pipeline, 'tag', { by: 'Ada' }, current.registry);
  return current;
}
const ok = () => mockFetch(() => anthropicReply('label'));

describe('policies', () => {
  it('masks PII before sending and logs the masked prompt with counts', async () => {
    const p = setup('  pii: { mode: mask }');
    const m = ok();
    const out = await p.run({ fetch: m.fetch });
    expect(out.run.status).toBe('ok');
    const sent = m.calls.map((c) => JSON.stringify(c.body.messages));
    expect(sent.join()).not.toMatch(/jane\.doe|555|4111/);
    expect(sent[0]).toContain('[EMAIL_1]');
    expect(sent[0]).toContain('[PHONE_1]');
    expect(sent[1]).toContain('[CARD_1]');
    const calls = await p.store.listCalls();
    expect(calls.map((c) => c.pii_masked_count)).toEqual([2, 1, 0]);
    expect(JSON.stringify(calls)).not.toMatch(/jane\.doe|4111 1111/);
    const pii = out.policyResults.find((r) => r.policy === 'pii');
    expect(pii).toMatchObject({ decision: 'transform', maskedCount: 3 });
    // cached rows are logged masked too
    await p.engine.dropTable('tagged');
    await p.run({ fetch: m.fetch });
    const cached = (await p.store.listCalls()).filter((c) => c.status === 'cached');
    expect(cached).toHaveLength(3);
    expect(JSON.stringify(cached)).not.toMatch(/jane\.doe/);
  });

  it('block mode skips rows with PII and records policy_blocked calls', async () => {
    const p = setup('  pii: { mode: block, detect: [email] }');
    const m = ok();
    await p.run({ fetch: m.fetch });
    expect(m.calls).toHaveLength(2);
    const calls = await p.store.listCalls();
    expect(calls.find((c) => c.row_key === '1')).toMatchObject({
      status: 'policy_blocked',
      response_text: null,
    });
    // the unsent prompt is logged for review, but never with the PII in it
    expect(calls.find((c) => c.row_key === '1')!.prompt_text).toBe(
      'Tag: Contact me at [EMAIL_1] or [PHONE_1]',
    );
    expect(JSON.stringify(calls)).not.toMatch(/jane\.doe/);
    const rows = await p.engine.readRows('tagged');
    expect(rows[0]).toMatchObject({ tag: null, tag_status: 'policy_blocked' });
  });

  it('models_allowed blocks the run before any call', async () => {
    const p = setup('  models_allowed: [claude-sonnet-4-6]');
    const m = ok();
    const out = await p.run({ fetch: m.fetch });
    expect(out.run.status).toBe('blocked');
    expect(out.blockedReasons.join()).toMatch(/not in models_allowed/);
    expect(m.calls).toHaveLength(0);
  });

  it('budget: refuses runs estimated over budget, and stops mid run when spend reaches it', async () => {
    const tiny = setup('  budget_usd_per_run: 0.0000001');
    const m = ok();
    const out = await tiny.run({ fetch: m.fetch });
    expect(out.run.status).toBe('blocked');
    expect(out.blockedReasons.join()).toMatch(/over the budget/);
    expect(m.calls).toHaveLength(0);
    await tiny.engine.close();

    // estimate fits (max_tokens 50 at most) but real usage is larger: the run stops
    const p = setup('  budget_usd_per_run: 0.0006');
    const pricey = mockFetch(() =>
      anthropicReply('label', { input_tokens: 500, output_tokens: 10 }),
    );
    const run = await p.run({ fetch: pricey.fetch });
    expect(pricey.calls.length).toBeLessThan(3);
    expect(run.run.status).not.toBe('ok');
    expect(
      run.policyResults.some((r) => r.policy === 'budget_usd_per_run' && r.decision === 'block'),
    ).toBe(true);
  });

  it('max_rows_per_llm_step blocks large inputs', async () => {
    const p = setup('  max_rows_per_llm_step: 2');
    const out = await p.run({ fetch: ok().fetch });
    expect(out.run.status).toBe('blocked');
    expect(out.blockedReasons.join()).toMatch(/exceeds max_rows_per_llm_step/);
  });

  it('runs custom policies from the plugin registry', async () => {
    const registry = createDefaultRegistry();
    const keywordPolicy: PolicyDefinition<{ words: string[] }> = {
      id: 'blocked_keywords',
      label: 'Blocked keywords',
      schema: z.object({ words: z.array(z.string()) }),
      beforeCall({ config, prompt }) {
        const hit = config.words.find((w) => prompt.toLowerCase().includes(w));
        return hit
          ? { decision: 'block', scope: 'row', reason: `contains "${hit}"` }
          : { decision: 'allow' };
      },
    };
    registry.registerPolicy(keywordPolicy);
    const p = setup('  blocked_keywords: { words: [charged] }', { registry });
    const m = ok();
    await p.run({ fetch: m.fetch });
    expect(m.calls).toHaveLength(2);
    const blocked = (await p.store.listCalls()).find((c) => c.row_key === '2')!;
    expect(blocked.status).toBe('policy_blocked');
    expect(blocked.error_message).toMatch(/charged/);
  });

  it('rejects unknown policies at validation time', () => {
    expect(() => setup('  no_such_policy: true')).toThrow(/no_such_policy/);
  });
});

describe('approvals and exports', () => {
  it('full runs and exports refuse draft steps; --allow-draft marks the run non production', async () => {
    const p = setup('  pii: { mode: mask }', { approve: false });
    const m = ok();
    const refused = await p.run({ fetch: m.fetch });
    expect(refused.run.status).toBe('blocked');
    expect(refused.blockedReasons.join()).toMatch(/tag.*(draft|approv)/i);

    const draftRun = await p.run({ fetch: m.fetch, allowDraft: true });
    expect(draftRun.run.status).toBe('ok');
    expect(draftRun.run.allow_draft).toBe(true);
    const report = buildAuditReport({
      pipeline: p.pipeline,
      registry: p.registry,
      run: draftRun.run,
      calls: await p.store.listCalls(),
      state: await p.store.loadRunState(),
    });
    expect(report.production).toBe(false);
    expect(report.non_production_reason).toMatch(/draft/i);
  });

  it('builds an audit report with hashes, approvals, policy results and LLM totals', async () => {
    const p = setup('  pii: { mode: mask }');
    const out = await p.run({ fetch: ok().fetch });
    const report = buildAuditReport({
      pipeline: p.pipeline,
      registry: p.registry,
      run: out.run,
      calls: await p.store.listCalls(),
      state: await p.store.loadRunState(),
    });
    expect(report.production).toBe(true);
    expect(report.pipeline.hash).toBe(out.run.pipeline_hash);
    expect(report.datasets.find((d) => d.name === 'msgs')?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(report.steps.find((s) => s.id === 'tag')?.approval).toMatchObject({
      state: 'approved',
      by: 'Ada',
    });
    expect(report.llm).toMatchObject({ calls: 3, ok: 3, cached: 0, pii_masked: 3 });
    expect(report.policies.results.some((r) => r.policy === 'pii')).toBe(true);
    expect(report.sample_calls.length).toBeGreaterThan(0);
    expect(JSON.stringify(report)).not.toContain('test-key');
  });
});
