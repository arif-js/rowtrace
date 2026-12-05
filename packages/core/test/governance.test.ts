import { describe, expect, it } from 'vitest';
import {
  approvalStatus,
  approveStep,
  computeSignature,
  detectPii,
  diffGoverning,
  governingSnapshot,
  luhnValid,
  maskPii,
  renderAuditHtml,
  revokeApproval,
  serializePipeline,
  parsePipeline,
  type LlmStep,
} from '../src/index.js';
import { demo, registry } from './fixtures.js';

describe('PII detection', () => {
  it('validates card numbers with Luhn', () => {
    expect(luhnValid('4111111111111111')).toBe(true);
    expect(luhnValid('4111111111111112')).toBe(false);
  });

  it('finds emails, phones and cards but not random numbers', () => {
    const text =
      'Mail ana.b+x@example.co.uk or call +1 (415) 555-0134; card 4111 1111 1111 1111; order 1234567890123';
    const kinds = detectPii(text, ['email', 'phone', 'credit_card'])
      .map((f) => f.kind)
      .sort();
    expect(kinds).toEqual(['credit_card', 'email', 'phone']);
  });

  it('masks with stable numbered tokens', () => {
    const m = maskPii('a@x.io wrote to b@y.io, then a@x.io again', ['email']);
    expect(m.text).toBe('[EMAIL_1] wrote to [EMAIL_2], then [EMAIL_1] again');
    expect(m.count).toBe(3);
    expect(m.byKind).toEqual({ email: 3 });
  });

  it('respects the selected kinds', () => {
    expect(maskPii('a@x.io 4111111111111111', ['credit_card']).text).toBe('a@x.io [CARD_1]');
  });
});

describe('approvals', () => {
  const step = () => demo().steps.find((s) => s.id === 'classify') as LlmStep;

  it('signature covers governing fields only', () => {
    const s = step();
    const sig = computeSignature(s, registry);
    expect(sig).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(computeSignature({ ...s, description: 'changed', batch_size: 99 }, registry)).toBe(sig);
    expect(computeSignature({ ...s, prompt: s.prompt + '!' }, registry)).not.toBe(sig);
    expect(computeSignature({ ...s, model: 'claude-sonnet-4-6' }, registry)).not.toBe(sig);
    expect(computeSignature({ ...s, params: { temperature: 1 } }, registry)).not.toBe(sig);
    expect(computeSignature({ ...s, row_key: 'subject' }, registry)).not.toBe(sig);
  });

  it('approving records name, time, note and signature; edits turn it back into a draft', () => {
    const p = demo();
    expect(approvalStatus(step(), registry).state).toBe('draft');
    const approved = approveStep(p, 'classify', { by: 'Ada', note: 'checked 25 rows' }, registry);
    const s = approved.steps.find((x) => x.id === 'classify') as LlmStep;
    expect(s.approval).toMatchObject({
      status: 'approved',
      by: 'Ada',
      note: 'checked 25 rows',
      signature: computeSignature(s, registry),
    });
    expect(Date.parse(s.approval!.at!)).not.toBeNaN();
    expect(approvalStatus(s, registry).state).toBe('approved');

    // the approval survives a YAML round trip
    const round = parsePipeline(serializePipeline(approved), registry);
    expect(
      approvalStatus(
        round.steps.find((x) => x.id === 'classify')!,
        registry,
      ).state,
    ).toBe('approved');

    const edited = { ...s, prompt: s.prompt.replace('Classify', 'Categorize') };
    expect(approvalStatus(edited, registry).state).toBe('changed');
    const diff = diffGoverning(governingSnapshot(s, registry), governingSnapshot(edited, registry));
    expect(diff.map((d) => d.field)).toEqual(['prompt']);

    const revoked = revokeApproval(approved, 'classify');
    expect(
      approvalStatus(
        revoked.steps.find((x) => x.id === 'classify')!,
        registry,
      ).state,
    ).toBe('draft');
  });

  it('refuses to approve non governed steps', () => {
    expect(() => approveStep(demo(), 'clean', { by: 'Ada' }, registry)).toThrow();
  });
});

describe('audit html', () => {
  it('escapes untrusted content', () => {
    const html = renderAuditHtml({
      report_version: 1,
      generated_at: 'now',
      rowtrace_version: '0.1.0',
      production: true,
      pipeline: { name: '<script>alert(1)</script>', version: 1, hash: 'h' },
      run: {
        run_id: 'r',
        pipeline_hash: 'h',
        started_at: 'a',
        finished_at: 'b',
        mode: 'full',
        status: 'ok',
        steps_run: [],
        totals_json: '{}',
        policy_results_json: '[]',
        totals: {},
      },
      datasets: [],
      steps: [],
      policies: { config: {}, results: [] },
      llm: {
        calls: 0,
        ok: 0,
        cached: 0,
        failed: 0,
        invalid_json: 0,
        policy_blocked: 0,
        input_tokens: 0,
        output_tokens: 0,
        cost_usd: 0,
        cost_unknown_calls: 0,
        pii_masked: 0,
        by_step: {},
      },
      sample_calls: [],
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
