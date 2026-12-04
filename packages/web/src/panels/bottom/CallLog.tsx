import { useEffect, useMemo, useState } from 'react';
import type { CallRecord } from '@rowtrace/core';
import { useApp } from '../../app/store';
import { Empty, formatCost, formatNumber } from '../../lib/ui';
import { VirtualTable, type VColumn } from './VirtualTable';

const STATUS_CLS: Record<string, string> = {
  ok: 'bg-emerald-100 text-emerald-800',
  cached: 'bg-sky-100 text-sky-800',
  invalid_json: 'bg-amber-100 text-amber-800',
  policy_blocked: 'bg-violet-100 text-violet-800',
  error: 'bg-red-100 text-red-800',
};

export function CallLog() {
  const { session, callsVersion, runs } = useApp();
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [runId, setRunId] = useState('');
  const [stepId, setStepId] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<number | null>(null);

  useEffect(() => {
    if (!session) return;
    void session.listCalls().then((c) => setCalls(c.slice().reverse()));
  }, [session, callsVersion]);

  const filtered = useMemo(() => {
    const needle = q.toLowerCase();
    return calls.filter(
      (c) =>
        (!runId || c.run_id === runId) &&
        (!stepId || c.step_id === stepId) &&
        (!status || c.status === status) &&
        (!needle ||
          c.row_key.toLowerCase().includes(needle) ||
          c.prompt_text.toLowerCase().includes(needle) ||
          (c.response_text ?? '').toLowerCase().includes(needle)),
    );
  }, [calls, runId, stepId, status, q]);
  const steps = useMemo(() => [...new Set(calls.map((c) => c.step_id))], [calls]);
  const totals = useMemo(() => {
    let cost = 0;
    let unknown = 0;
    let tokens = 0;
    for (const c of filtered) {
      if (c.status === 'cached') continue;
      if (c.cost_usd === null) unknown++;
      else cost += c.cost_usd;
      tokens += c.input_tokens + c.output_tokens;
    }
    return { cost, unknown, tokens };
  }, [filtered]);
  const current = sel !== null ? filtered[sel] : undefined;

  const columns: VColumn<CallRecord>[] = [
    {
      key: 'status',
      header: 'status',
      width: 100,
      render: (c) => <span className={`badge ${STATUS_CLS[c.status] ?? ''}`}>{c.status}</span>,
    },
    { key: 'step', header: 'step', width: 110, render: (c) => c.step_id },
    {
      key: 'row',
      header: 'row key',
      width: 120,
      render: (c) => <span className="font-mono">{c.row_key}</span>,
    },
    { key: 'model', header: 'model', width: 150, render: (c) => c.model },
    {
      key: 'pii',
      header: 'PII masked',
      width: 80,
      align: 'right',
      render: (c) => c.pii_masked_count || '',
    },
    {
      key: 'tok',
      header: 'tokens in/out',
      width: 100,
      align: 'right',
      render: (c) => `${c.input_tokens}/${c.output_tokens}`,
    },
    {
      key: 'cost',
      header: 'cost',
      width: 80,
      align: 'right',
      render: (c) => (c.status === 'cached' ? '-' : formatCost(c.cost_usd)),
    },
    {
      key: 'lat',
      header: 'latency',
      width: 70,
      align: 'right',
      render: (c) => (c.status === 'cached' ? '-' : `${c.latency_ms} ms`),
    },
    {
      key: 'at',
      header: 'started',
      width: 160,
      render: (c) => c.started_at.replace('T', ' ').slice(0, 19),
    },
    { key: 'mode', header: 'mode', width: 70, render: (c) => c.mode ?? 'full' },
    {
      key: 'resp',
      header: 'response',
      width: 320,
      render: (c) => c.error_message ?? c.response_text ?? '',
    },
  ];

  if (!calls.length)
    return (
      <Empty title="No LLM calls yet">
        Every LLM call is logged here, including failures and cache hits, with the prompt exactly as
        sent after PII masking.
      </Empty>
    );
  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-100 px-2 py-1 text-[12px]">
        <select
          className="input w-auto py-0.5 text-[12px]"
          value={runId}
          onChange={(e) => {
            setRunId(e.target.value);
            setSel(null);
          }}
        >
          <option value="">all runs</option>
          {runs.map((r) => (
            <option key={r.run_id} value={r.run_id}>
              {r.run_id} ({r.mode})
            </option>
          ))}
        </select>
        <select
          className="input w-auto py-0.5 text-[12px]"
          value={stepId}
          onChange={(e) => {
            setStepId(e.target.value);
            setSel(null);
          }}
        >
          <option value="">all steps</option>
          {steps.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          className="input w-auto py-0.5 text-[12px]"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setSel(null);
          }}
          data-testid="call-status-filter"
        >
          <option value="">any status</option>
          {Object.keys(STATUS_CLS).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <input
          className="input w-48 py-0.5 text-[12px]"
          placeholder="search row key, prompt, response"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setSel(null);
          }}
        />
        <div className="flex-1" />
        <span className="text-slate-500" data-testid="call-count">
          {formatNumber(filtered.length)} calls · {formatNumber(totals.tokens)} tokens ·{' '}
          {formatCost(totals.cost)}
          {totals.unknown ? ` + ${totals.unknown} unknown` : ''}
        </span>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <VirtualTable
            rows={filtered}
            columns={columns}
            onRowClick={(_, i) => setSel(i)}
            selected={sel}
            testId="call-grid"
          />
        </div>
        {current && <CallDetail call={current} onClose={() => setSel(null)} />}
      </div>
    </div>
  );
}

function CallDetail({ call, onClose }: { call: CallRecord; onClose: () => void }) {
  let parsed: string | null = null;
  try {
    parsed = call.parsed_json ? JSON.stringify(JSON.parse(call.parsed_json), null, 2) : null;
  } catch {
    parsed = call.parsed_json;
  }
  return (
    <div
      className="w-[420px] shrink-0 overflow-y-auto border-l border-slate-200 p-3 text-[12px]"
      data-testid="call-detail"
    >
      <div className="mb-2 flex items-center">
        <div className="flex-1 font-semibold">
          {call.step_id} · <span className="font-mono">{call.row_key}</span>
        </div>
        <button className="btn py-0 text-[12px]" onClick={onClose}>
          close
        </button>
      </div>
      <dl className="mb-2 grid grid-cols-[110px_1fr] gap-y-0.5 text-slate-600">
        <dt>status</dt>
        <dd>{call.status}</dd>
        <dt>provider/model</dt>
        <dd>
          {call.provider} / {call.model}
        </dd>
        <dt>params</dt>
        <dd className="font-mono">{call.params_json}</dd>
        <dt>signature</dt>
        <dd className="break-all font-mono text-[10px]">{call.step_signature}</dd>
        <dt>row hash</dt>
        <dd className="break-all font-mono text-[10px]">{call.row_hash}</dd>
        <dt>PII masked</dt>
        <dd>{call.pii_masked_count}</dd>
        <dt>run</dt>
        <dd className="font-mono">{call.run_id}</dd>
      </dl>
      {call.error_message && (
        <Block title="Error" text={call.error_message} cls="bg-red-50 text-red-800" />
      )}
      <Block title="Prompt as sent (after masking)" text={call.prompt_text} />
      <Block title="Raw response" text={call.response_text ?? '(none)'} />
      {parsed && <Block title="Parsed output" text={parsed} />}
    </div>
  );
}

function Block({
  title,
  text,
  cls = 'bg-slate-50',
}: {
  title: string;
  text: string;
  cls?: string;
}) {
  return (
    <div className="mb-2">
      <div className="panel-title mb-0.5">{title}</div>
      <pre
        className={`max-h-60 overflow-auto whitespace-pre-wrap break-words rounded p-2 font-mono text-[11px] ${cls}`}
      >
        {text}
      </pre>
    </div>
  );
}
