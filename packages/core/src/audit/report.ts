import type { Pipeline } from '../spec/schema.js';
import type { PluginRegistry } from '../plugins/types.js';
import type { CallRecord, RunRecord } from './types.js';
import type { PolicyResult } from '../policy/types.js';
import { approvalStatus, isGoverned } from '../approval/index.js';
import { buildGraph } from '../graph/index.js';
import { pipelineHash, stepDefinitionHash } from '../hash/index.js';
import type { RunState } from '../planner/state.js';

export const ROWTRACE_VERSION = '0.1.0';

export interface AuditDataset {
  name: string;
  producer: string;
  hash: string | null;
  rows: number | null;
  file?: string;
}

export interface AuditReport {
  report_version: 1;
  generated_at: string;
  rowtrace_version: string;
  production: boolean;
  non_production_reason?: string;
  pipeline: { name: string; version: number; hash: string; description?: string };
  run: RunRecord & { totals: Record<string, unknown> };
  datasets: AuditDataset[];
  steps: {
    id: string;
    type: string;
    inputs: string[];
    output?: string;
    definition: Record<string, unknown>;
    definition_hash: string;
    status: string;
    approval?: { state: string; signature: string; by?: string; at?: string; note?: string };
  }[];
  policies: { config: Record<string, unknown>; results: PolicyResult[] };
  llm: {
    calls: number;
    ok: number;
    cached: number;
    failed: number;
    invalid_json: number;
    policy_blocked: number;
    input_tokens: number;
    output_tokens: number;
    cost_usd: number;
    cost_unknown_calls: number;
    pii_masked: number;
    by_step: Record<
      string,
      { calls: number; cached: number; failed: number; cost_usd: number; models: string[] }
    >;
  };
  sample_calls: CallRecord[];
}

export interface AuditInput {
  pipeline: Pipeline;
  registry?: PluginRegistry;
  run: RunRecord;
  calls: CallRecord[];
  state?: RunState;
  rowCounts?: Record<string, number>;
  /** max sample calls per step */
  samplePerStep?: number;
  now?: Date;
}

export function buildAuditReport(input: AuditInput): AuditReport {
  const { pipeline, run, registry } = input;
  const calls = input.calls.filter((c) => c.run_id === run.run_id);
  const graph = buildGraph(pipeline);
  const totals = safeJson(run.totals_json) as Record<string, any>;
  const stepTotals = (totals.steps ?? {}) as Record<string, { status?: string }>;

  const datasets: AuditDataset[] = [];
  for (const [name, producer] of graph.producers) {
    const st = input.state?.steps[producer];
    const node = graph.nodes.get(producer)!;
    datasets.push({
      name,
      producer,
      hash: st?.hash ?? null,
      rows: input.rowCounts?.[name] ?? st?.rowCount ?? null,
      ...(node.step.type === 'source' && node.step.path ? { file: String(node.step.path) } : {}),
    });
  }

  const steps = graph.order.map((id) => {
    const node = graph.nodes.get(id)!;
    const { approval: _a, ui: _u, ...definition } = node.step as Record<string, unknown>;
    const governed = isGoverned(node.step, registry);
    const a = governed ? approvalStatus(node.step, registry) : undefined;
    return {
      id,
      type: node.step.type,
      inputs: node.inputs,
      ...(node.output ? { output: node.output } : {}),
      definition,
      definition_hash: stepDefinitionHash(node.step),
      status:
        stepTotals[id]?.status ?? (input.state?.steps[id]?.status === 'done' ? 'fresh' : 'not run'),
      ...(a
        ? {
            approval: {
              state: a.state,
              signature: a.signature,
              ...(a.approval
                ? {
                    by: a.approval.by,
                    at: String(a.approval.at),
                    ...(a.approval.note ? { note: a.approval.note } : {}),
                  }
                : {}),
            },
          }
        : {}),
    };
  });

  const llm: AuditReport['llm'] = {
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
  };
  for (const c of calls) {
    const s = (llm.by_step[c.step_id] ??= {
      calls: 0,
      cached: 0,
      failed: 0,
      cost_usd: 0,
      models: [],
    });
    if (!s.models.includes(c.model)) s.models.push(c.model);
    llm.pii_masked += c.pii_masked_count;
    if (c.status === 'cached') {
      llm.cached++;
      s.cached++;
      continue;
    }
    if (c.status === 'policy_blocked') {
      llm.policy_blocked++;
      continue;
    }
    llm.calls++;
    s.calls++;
    if (c.status === 'ok') llm.ok++;
    else {
      llm.failed++;
      s.failed++;
      if (c.status === 'invalid_json') llm.invalid_json++;
    }
    llm.input_tokens += c.input_tokens;
    llm.output_tokens += c.output_tokens;
    if (c.cost_usd === null) llm.cost_unknown_calls++;
    else {
      llm.cost_usd += c.cost_usd;
      s.cost_usd += c.cost_usd;
    }
  }
  llm.cost_usd = Number(llm.cost_usd.toFixed(6));

  const per = input.samplePerStep ?? 10;
  const sample: CallRecord[] = [];
  const counts: Record<string, number> = {};
  // Prefer real calls, then failures, then cached rows.
  const rank = (c: CallRecord) => (c.status === 'ok' ? 0 : c.status === 'cached' ? 2 : 1);
  for (const c of [...calls].sort((a, b) => rank(a) - rank(b))) {
    if ((counts[c.step_id] ?? 0) >= per) continue;
    counts[c.step_id] = (counts[c.step_id] ?? 0) + 1;
    sample.push(c);
  }

  const production = run.mode === 'full' && !run.allow_draft && run.status === 'ok';
  return {
    report_version: 1,
    generated_at: (input.now ?? new Date()).toISOString(),
    rowtrace_version: ROWTRACE_VERSION,
    production,
    ...(production
      ? {}
      : {
          non_production_reason:
            run.mode === 'preview'
              ? 'preview run on a sample'
              : run.allow_draft
                ? 'run allowed draft (unapproved) LLM steps'
                : `run status is ${run.status}`,
        }),
    pipeline: {
      name: pipeline.name,
      version: pipeline.version,
      hash: pipelineHash(pipeline),
      ...(pipeline.description ? { description: pipeline.description } : {}),
    },
    run: { ...run, totals },
    datasets,
    steps,
    policies: {
      config: pipeline.policies ?? {},
      results: safeJson(run.policy_results_json) as PolicyResult[],
    },
    llm,
    sample_calls: sample,
  };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function money(v: number | null | undefined): string {
  return v === null || v === undefined ? 'unknown' : `$${v.toFixed(4)}`;
}

/** Self-contained HTML audit report (no external assets). */
export function renderAuditHtml(report: AuditReport): string {
  const r = report;
  const stepRows = r.steps
    .map(
      (s) =>
        `<tr><td><code>${esc(s.id)}</code></td><td>${esc(s.type)}</td><td>${esc(s.inputs.join(', '))}</td><td>${esc(s.output ?? '')}</td><td>${esc(s.status)}</td><td>${
          s.approval
            ? `<span class="badge ${s.approval.state === 'approved' ? 'ok' : 'warn'}">${esc(s.approval.state)}</span>${s.approval.by ? ` by ${esc(s.approval.by)} at ${esc(s.approval.at)}` : ''}${s.approval.note ? `<br><small>${esc(s.approval.note)}</small>` : ''}<br><small><code>${esc(s.approval.signature)}</code></small>`
            : '<span class="muted">n/a</span>'
        }</td><td><small><code>${esc(s.definition_hash.slice(0, 16))}</code></small></td></tr>`,
    )
    .join('');
  const defs = r.steps
    .filter((s) => !s.id.startsWith('@'))
    .map(
      (s) =>
        `<details><summary><code>${esc(s.id)}</code> (${esc(s.type)})</summary><pre>${esc(JSON.stringify(s.definition, null, 2))}</pre></details>`,
    )
    .join('');
  const datasetRows = r.datasets
    .map(
      (d) =>
        `<tr><td><code>${esc(d.name)}</code></td><td>${esc(d.producer)}</td><td>${esc(d.file ?? '')}</td><td>${d.rows ?? ''}</td><td><small><code>${esc(d.hash ?? 'n/a')}</code></small></td></tr>`,
    )
    .join('');
  const policyRows = r.policies.results
    .map(
      (p) =>
        `<tr><td>${esc(p.policy)}</td><td>${esc(p.phase)}</td><td>${esc(p.stepId ?? '')}</td><td><span class="badge ${p.decision === 'block' ? 'bad' : p.decision === 'transform' ? 'warn' : 'ok'}">${esc(p.decision)}</span></td><td>${p.count ?? ''}</td><td>${esc(p.reason ?? '')}${p.maskedCount ? ` (${p.maskedCount} values masked)` : ''}</td></tr>`,
    )
    .join('');
  const byStep = Object.entries(r.llm.by_step)
    .map(
      ([id, s]) =>
        `<tr><td><code>${esc(id)}</code></td><td>${esc(s.models.join(', '))}</td><td>${s.calls}</td><td>${s.cached}</td><td>${s.failed}</td><td>${money(s.cost_usd)}</td></tr>`,
    )
    .join('');
  const calls = r.sample_calls
    .map(
      (
        c,
      ) => `<details><summary><code>${esc(c.step_id)}</code> row <code>${esc(c.row_key)}</code> <span class="badge ${c.status === 'ok' || c.status === 'cached' ? 'ok' : 'bad'}">${esc(c.status)}</span> ${esc(c.model)} ${c.input_tokens}/${c.output_tokens} tok ${money(c.cost_usd)} ${c.latency_ms}ms</summary>
<h4>Prompt sent${c.pii_masked_count ? ` (${c.pii_masked_count} PII values masked)` : ''}</h4><pre>${esc(c.prompt_text)}</pre>
<h4>Response</h4><pre>${esc(c.response_text ?? '')}</pre>${c.error_message ? `<h4>Error</h4><pre>${esc(c.error_message)}</pre>` : ''}</details>`,
    )
    .join('');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>rowtrace audit: ${esc(r.pipeline.name)} ${esc(r.run.run_id)}</title>
<style>
body{font:14px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;margin:0;color:#1c2330;background:#f6f7f9}
main{max-width:1100px;margin:0 auto;padding:32px 24px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:32px 0 8px;border-bottom:1px solid #dde1e7;padding-bottom:4px}
table{border-collapse:collapse;width:100%;background:#fff;border:1px solid #dde1e7}
th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #eef0f3;vertical-align:top}th{background:#f0f2f5;font-weight:600}
code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}pre{background:#fff;border:1px solid #dde1e7;padding:8px;white-space:pre-wrap;word-break:break-word}
.badge{display:inline-block;padding:0 6px;border-radius:4px;font-size:12px;font-weight:600}.ok{background:#dcf5e3;color:#14532d}.warn{background:#fdf0cf;color:#713f12}.bad{background:#fde0e0;color:#7f1d1d}
.muted{color:#6b7280}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
.card{background:#fff;border:1px solid #dde1e7;padding:10px}.card b{display:block;font-size:18px}
details{background:#fff;border:1px solid #dde1e7;margin:4px 0;padding:6px 8px}summary{cursor:pointer}
.banner{padding:10px 12px;margin:12px 0;border:1px solid}
</style></head><body><main>
<h1>Audit report: ${esc(r.pipeline.name)}</h1>
<div class="muted">Run <code>${esc(r.run.run_id)}</code> · ${esc(r.run.mode)} · status <b>${esc(r.run.status)}</b> · started ${esc(r.run.started_at)} · finished ${esc(r.run.finished_at)}</div>
<div class="muted">Pipeline hash <code>${esc(r.pipeline.hash)}</code> · spec version ${r.pipeline.version} · generated ${esc(r.generated_at)} by rowtrace ${esc(r.rowtrace_version)}</div>
${r.production ? '<div class="banner ok">Production run: every LLM step was approved and all policies passed.</div>' : `<div class="banner warn">Not a production run: ${esc(r.non_production_reason)}.</div>`}
<h2>LLM totals</h2>
<div class="grid">
<div class="card">Calls<b>${r.llm.calls}</b></div><div class="card">Cache hits<b>${r.llm.cached}</b></div><div class="card">Failures<b>${r.llm.failed}</b></div>
<div class="card">Policy blocked<b>${r.llm.policy_blocked}</b></div><div class="card">Tokens in / out<b>${r.llm.input_tokens} / ${r.llm.output_tokens}</b></div>
<div class="card">Cost<b>${money(r.llm.cost_usd)}${r.llm.cost_unknown_calls ? ` + ${r.llm.cost_unknown_calls} unknown` : ''}</b></div><div class="card">PII values masked<b>${r.llm.pii_masked}</b></div>
</div>
${byStep ? `<table style="margin-top:8px"><tr><th>Step</th><th>Models</th><th>Calls</th><th>Cached</th><th>Failed</th><th>Cost</th></tr>${byStep}</table>` : ''}
<h2>Steps</h2><table><tr><th>Step</th><th>Type</th><th>Inputs</th><th>Output</th><th>Status</th><th>Approval</th><th>Definition hash</th></tr>${stepRows}</table>
<h2>Datasets</h2><table><tr><th>Dataset</th><th>Produced by</th><th>File</th><th>Rows</th><th>Content hash</th></tr>${datasetRows}</table>
<h2>Policies</h2><pre>${esc(JSON.stringify(r.policies.config, null, 2))}</pre>
${policyRows ? `<table><tr><th>Policy</th><th>Phase</th><th>Step</th><th>Decision</th><th>Count</th><th>Detail</th></tr>${policyRows}</table>` : '<p class="muted">No policy results.</p>'}
<h2>Step definitions</h2>${defs}
<h2>Sample of calls</h2>${calls || '<p class="muted">No LLM calls in this run.</p>'}
</main></body></html>`;
}
