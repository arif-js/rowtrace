import { describe, expect, it } from 'vitest';
import {
  CURRENT_SPEC_VERSION,
  migratePipeline,
  parsePipeline,
  parseYamlDocument,
  serializePipeline,
  validatePipeline,
  extractPlaceholders,
  renderTemplate,
  unknownPlaceholders,
  checkSelectOnly,
} from '../src/index.js';
import { DEMO_YAML, demo, registry } from './fixtures.js';

describe('parsePipeline', () => {
  it('parses the demo pipeline', () => {
    const p = demo();
    expect(p.name).toBe('support-ticket-triage');
    expect(p.steps.map((s) => s.id)).toEqual(['clean', 'classify', 'summary']);
    expect(p.datasets.tickets_raw!.path).toBe('data/tickets.csv');
    expect(p.policies.budget_usd_per_run).toBe(5);
  });

  it('reports YAML syntax errors', () => {
    expect(() => parsePipeline('version: 1\nname: [oops', registry)).toThrow(/not valid YAML/);
  });
});

describe('validatePipeline', () => {
  const base = () => parseYamlDocument(DEMO_YAML) as any;

  it('accepts the demo', () => {
    const r = validatePipeline(base(), registry);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('points at the step id for type specific errors', () => {
    const doc = base();
    delete doc.steps[0].sql;
    const r = validatePipeline(doc, registry);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatchObject({ stepId: 'clean', path: 'steps[0].sql' });
  });

  it('reports a missing field once, as required, without follow-on errors', () => {
    const doc = base();
    delete doc.steps[0].sql;
    const r = validatePipeline(doc, registry);
    expect(r.errors).toEqual([
      { path: 'steps[0].sql', message: 'is required', stepId: 'clean', severity: 'error' },
    ]);
  });

  it('validates transform aggregates: one known function each', () => {
    const doc = base();
    const agg = (aggregate: unknown) => {
      doc.steps[2].ops = [{ group_by: ['category'], aggregate }];
      return validatePipeline(doc, registry).errors.map((e) => e.message);
    };
    expect(agg({ n: { count: 'id' } })).toEqual([]);
    expect(agg({ n: { count: 'id', sum: 'id' } })).toContain(
      'each aggregate needs exactly one function, e.g. { avg: urgency }',
    );
    expect(agg({ n: { nope: 'id' } }).length).toBeGreaterThan(0);
  });

  it('rejects unknown step types and policies', () => {
    const doc = base();
    doc.steps[2].type = 'magic';
    doc.policies.nope = true;
    const r = validatePipeline(doc, registry);
    const msgs = r.errors.map((e) => e.message).join('\n');
    expect(msgs).toMatch(/unknown step type "magic"/);
    expect(msgs).toMatch(/unknown policy "nope"/);
  });

  it('detects duplicate ids, duplicate outputs, missing inputs and cycles', () => {
    const doc = base();
    doc.steps.push({
      id: 'clean',
      type: 'sql',
      inputs: ['tickets_raw'],
      output: 'x',
      sql: 'SELECT 1',
    });
    doc.steps.push({
      id: 'dup',
      type: 'sql',
      inputs: ['tickets_raw'],
      output: 'tickets_clean',
      sql: 'SELECT 1',
    });
    doc.steps.push({ id: 'lost', type: 'sql', inputs: ['nowhere'], output: 'y', sql: 'SELECT 1' });
    doc.steps.push({ id: 'a', type: 'sql', inputs: ['bb'], output: 'aa', sql: 'SELECT 1' });
    doc.steps.push({ id: 'b', type: 'sql', inputs: ['aa'], output: 'bb', sql: 'SELECT 1' });
    const msgs = validatePipeline(doc, registry).errors.map((e) => `${e.stepId}: ${e.message}`);
    expect(msgs).toContain('clean: duplicate step id "clean"');
    expect(
      msgs.some((m) =>
        m.startsWith('dup: output "tickets_clean" is already produced by step "clean"'),
      ),
    ).toBe(true);
    expect(msgs).toContain('lost: input "nowhere" is not a dataset or the output of any step');
    expect(msgs.some((m) => /cycle detected: (a -> b -> a|b -> a -> b)/.test(m))).toBe(true);
  });

  it('rejects non-SELECT SQL steps', () => {
    const doc = base();
    doc.steps[0].sql = 'DROP TABLE tickets_raw';
    const r = validatePipeline(doc, registry);
    expect(r.errors[0]!.message).toMatch(/Only SELECT or WITH/);
    doc.steps[0].sql = 'SELECT 1; DELETE FROM tickets_raw';
    expect(validatePipeline(doc, registry).errors[0]!.message).toMatch(/single statement/);
  });

  it('validates policy configs', () => {
    const doc = base();
    doc.policies.pii = { mode: 'shout' };
    const r = validatePipeline(doc, registry);
    expect(r.errors[0]!.path).toBe('policies.pii.mode');
  });

  it('rejects reserved and invalid names', () => {
    const doc = base();
    doc.steps[0].output = '_rowtrace_calls';
    expect(validatePipeline(doc, registry).errors[0]!.message).toMatch(/reserved/);
    doc.steps[0].output = 'has space';
    expect(validatePipeline(doc, registry).errors[0]!.message).toMatch(/letters/);
  });

  it('requires outputs and input counts per step type', () => {
    const doc = base();
    delete doc.steps[0].output;
    doc.steps[1].inputs = ['tickets_raw', 'tickets_raw'];
    const msgs = validatePipeline(doc, registry).errors.map((e) => e.message);
    expect(msgs).toContain('step "clean" needs an output dataset name');
    expect(msgs).toContain('step "classify" accepts at most 1 input(s)');
  });

  it('checks transform joins are listed as inputs', () => {
    const doc = base();
    doc.steps[2].ops = [{ join: 'tickets_raw', on: ['id'] }];
    expect(validatePipeline(doc, registry).errors[0]!.message).toMatch(
      /join dataset "tickets_raw" must also be listed/,
    );
  });
});

describe('serializePipeline', () => {
  it('round-trips with a stable key order', () => {
    const p = demo();
    const text = serializePipeline(p);
    const again = serializePipeline(parsePipeline(text, registry));
    expect(again).toBe(text);
    expect(text.indexOf('version:')).toBe(0);
    expect(text).toContain('sql: |');
    expect(text).toContain('prompt: |');
    expect(text).toContain('inputs: [ tickets_raw ]');
    const step = text.slice(text.indexOf('- id: classify'));
    expect(step.indexOf('type: llm')).toBeLessThan(step.indexOf('provider:'));
    expect(step.indexOf('provider:')).toBeLessThan(step.indexOf('prompt:'));
  });

  it('orders keys regardless of input order', () => {
    const a = demo();
    const b = {
      ...a,
      steps: a.steps.map((s) => Object.fromEntries(Object.entries(s).reverse())),
    } as typeof a;
    expect(serializePipeline(b)).toBe(serializePipeline(a));
  });
});

describe('migratePipeline', () => {
  it('assumes the current version when missing', () => {
    const r = migratePipeline({ name: 'x' });
    expect(r.document.version).toBe(CURRENT_SPEC_VERSION);
    expect(r.warnings[0]).toMatch(/missing/);
  });
  it('refuses newer versions', () => {
    expect(() => migratePipeline({ version: 99, name: 'x' })).toThrow(
      /newer than this rowtrace supports/,
    );
  });
  it('refuses non objects', () => {
    expect(() => migratePipeline('hello')).toThrow(/mapping/);
  });
});

describe('templates', () => {
  it('extracts and renders placeholders', () => {
    const t = 'Hi {{ name }}, about {{subject}} and {{name}}';
    expect(extractPlaceholders(t)).toEqual(['name', 'subject']);
    expect(renderTemplate(t, { name: 'Ana', subject: 42 })).toBe('Hi Ana, about 42 and Ana');
    expect(renderTemplate('{{x}}', { x: null })).toBe('');
    expect(unknownPlaceholders(t, ['name'])).toEqual(['subject']);
  });
});

describe('checkSelectOnly', () => {
  it.each([
    ['SELECT 1', null],
    ['WITH a AS (SELECT 1) SELECT * FROM a', null],
    ["SELECT 'DROP TABLE x' AS s", null],
    ['SELECT 1; -- trailing', null],
    ['FROM t', null],
  ])('allows %s', (sql, expected) => expect(checkSelectOnly(sql)).toBe(expected));
  it.each([
    'INSERT INTO t VALUES (1)',
    "COPY t TO 'x.csv'",
    'SELECT 1; SELECT 2',
    "ATTACH 'x.db'",
    '',
    'WITH a AS (DELETE FROM t) SELECT 1',
  ])('rejects %s', (sql) => expect(checkSelectOnly(sql)).not.toBeNull());
});
