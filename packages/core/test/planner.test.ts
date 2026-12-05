import { describe, expect, it } from 'vitest';
import {
  approveStep,
  emptyRunState,
  planPipeline,
  selectSteps,
  type Pipeline,
  type RunState,
} from '../src/index.js';
import { demo, registry } from './fixtures.js';

const sources = { '@tickets_raw': 'filehash1' };

function approved(p: Pipeline): Pipeline {
  return approveStep(p, 'classify', { by: 'Arif', at: '2026-12-04T10:00:00Z' }, registry);
}

function runAll(p: Pipeline, state: RunState, src = sources) {
  const plan = planPipeline({ pipeline: p, registry, state, sourceHashes: src });
  for (const s of plan.steps)
    if (s.status === 'stale')
      state.steps[s.id] = { hash: s.hash, status: 'done', runId: 'r', finishedAt: 'now' };
  return plan;
}

describe('planner', () => {
  it('marks everything stale on first run, LLM draft as blocked', () => {
    const plan = planPipeline({
      pipeline: demo(),
      registry,
      state: emptyRunState(),
      sourceHashes: sources,
    });
    const byId = Object.fromEntries(plan.steps.map((s) => [s.id, s]));
    expect(byId['@tickets_raw']!.status).toBe('stale');
    expect(byId['clean']!.status).toBe('stale');
    expect(byId['classify']!.status).toBe('blocked');
    expect(byId['classify']!.reasons.map((r) => r.code)).toContain('unapproved');
    expect(byId['summary']!.reasons.map((r) => r.code)).toEqual(['upstream_blocked']);
  });

  it('allows drafts with allowDraft', () => {
    const plan = planPipeline({
      pipeline: demo(),
      registry,
      state: emptyRunState(),
      sourceHashes: sources,
      allowDraft: true,
    });
    expect(plan.byId.get('classify')!.status).toBe('stale');
  });

  it('is fresh after a run and stale after a change', () => {
    const p = approved(demo());
    const state = emptyRunState();
    runAll(p, state);
    const fresh = planPipeline({ pipeline: p, registry, state, sourceHashes: sources });
    expect(fresh.steps.every((s) => s.status === 'fresh')).toBe(true);
    expect(selectSteps(fresh)).toEqual([]);

    const changed = {
      ...p,
      steps: p.steps.map((s) =>
        s.id === 'clean' ? { ...s, sql: (s.sql as string) + ' LIMIT 5' } : s,
      ),
    };
    const plan = planPipeline({ pipeline: changed, registry, state, sourceHashes: sources });
    expect(plan.byId.get('clean')!.reasons[0]!.code).toBe('definition_changed');
    expect(plan.byId.get('classify')!.reasons.map((r) => r.code)).toContain('input_changed');
    expect(selectSteps(plan)).toEqual(['clean', 'classify', 'summary']);
  });

  it('detects changed and missing files', () => {
    const p = approved(demo());
    const state = emptyRunState();
    runAll(p, state);
    const plan = planPipeline({
      pipeline: p,
      registry,
      state,
      sourceHashes: { '@tickets_raw': 'filehash2' },
    });
    expect(plan.byId.get('@tickets_raw')!.reasons[0]!.code).toBe('file_changed');
    expect(plan.byId.get('summary')!.status).toBe('stale');
    const missing = planPipeline({ pipeline: p, registry, state, sourceHashes: {} });
    expect(missing.byId.get('@tickets_raw')!.status).toBe('blocked');
    expect(missing.byId.get('summary')!.status).toBe('blocked');
  });

  it('editing a governed field makes the approved step draft again', () => {
    const p = approved(demo());
    const edited = {
      ...p,
      steps: p.steps.map((s) =>
        s.id === 'classify' ? { ...s, prompt: 'Different {{subject}}' } : s,
      ),
    };
    const plan = planPipeline({
      pipeline: edited,
      registry,
      state: emptyRunState(),
      sourceHashes: sources,
    });
    const c = plan.byId.get('classify')!;
    expect(c.approval).toBe('changed');
    expect(c.status).toBe('blocked');
    expect(c.reasons[0]!.code).toBe('approval_outdated');
  });

  it('reruns failed steps and missing outputs', () => {
    const p = approved(demo());
    const state = emptyRunState();
    runAll(p, state);
    state.steps['clean'] = { ...state.steps['clean']!, status: 'error', error: 'boom' };
    let plan = planPipeline({ pipeline: p, registry, state, sourceHashes: sources });
    expect(plan.byId.get('clean')!.reasons[0]!.code).toBe('last_run_failed');
    state.steps['clean']!.status = 'done';
    plan = planPipeline({
      pipeline: p,
      registry,
      state,
      sourceHashes: sources,
      existingTables: new Set(['tickets_raw', 'tickets_tagged', 'urgency_by_category']),
    });
    expect(plan.byId.get('clean')!.reasons.map((r) => r.code)).toEqual(['output_missing']);
    expect(plan.byId.get('classify')!.reasons.map((r) => r.code)).toEqual(['upstream_stale']);
  });

  it('runs a target with only its stale upstream', () => {
    const p = approved(demo());
    const state = emptyRunState();
    const plan = planPipeline({ pipeline: p, registry, state, sourceHashes: sources });
    expect(selectSteps(plan, 'clean')).toEqual(['@tickets_raw', 'clean']);
    expect(selectSteps(plan, 'tickets_raw')).toEqual(['@tickets_raw']);
    runAll(p, state);
    const fresh = planPipeline({ pipeline: p, registry, state, sourceHashes: sources });
    expect(selectSteps(fresh, 'summary')).toEqual(['summary']);
  });
});
