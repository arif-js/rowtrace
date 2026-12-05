import { useState } from 'react';
import type { Policies } from '@rowtrace/core';
import { useApp } from '../../app/store';
import { Field } from '../../lib/ui';
import { parsePolicyResults } from './RunsTab';

const PII = ['email', 'phone', 'credit_card'] as const;

export function PoliciesTab() {
  const { doc, updateDoc, runs, session } = useApp();
  const policies = (doc?.policies ?? {}) as Policies;
  const [runId, setRunId] = useState('');
  const run = runs.find((r) => r.run_id === runId) ?? runs[0];
  const results = parsePolicyResults(run);
  const setPolicy = (k: string, v: unknown) =>
    updateDoc((d) => {
      const next = { ...(d.policies ?? {}) } as Record<string, unknown>;
      if (v === undefined) delete next[k];
      else next[k] = v;
      return { ...d, policies: next };
    });
  const custom = Object.keys(policies).filter(
    (k) => !['models_allowed', 'pii', 'budget_usd_per_run', 'max_rows_per_llm_step'].includes(k),
  );
  const registered = session?.registry.policies().map((p) => p.id) ?? [];

  return (
    <div className="grid h-full grid-cols-2 gap-4 overflow-auto p-3 text-[12px]">
      <div className="space-y-3" data-testid="policy-editor">
        <div className="panel-title">
          Policies (checked before every LLM call and at the end of each run)
        </div>
        <Field label="Allowed models" help="Comma separated. Empty means any model.">
          <input
            className="input font-mono"
            key={JSON.stringify(policies.models_allowed)}
            defaultValue={policies.models_allowed?.join(', ') ?? ''}
            onBlur={(e) => {
              const v = e.target.value
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
              setPolicy('models_allowed', v.length ? v : undefined);
            }}
          />
        </Field>
        <Field label="PII handling">
          <div className="flex items-center gap-2">
            <select
              className="input w-auto"
              value={policies.pii?.mode ?? 'off'}
              onChange={(e) =>
                setPolicy(
                  'pii',
                  e.target.value === 'off' && !policies.pii
                    ? undefined
                    : { ...(policies.pii ?? { detect: [...PII] }), mode: e.target.value },
                )
              }
              data-testid="pii-mode"
            >
              <option value="mask">mask before sending</option>
              <option value="block">block the row</option>
              <option value="off">off</option>
            </select>
            {PII.map((k) => (
              <label key={k} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  disabled={!policies.pii}
                  checked={policies.pii?.detect?.includes(k) ?? false}
                  onChange={(e) => {
                    const cur = policies.pii?.detect ?? [...PII];
                    setPolicy('pii', {
                      ...policies.pii,
                      detect: e.target.checked ? [...cur, k] : cur.filter((x) => x !== k),
                    });
                  }}
                />
                {k.replace('_', ' ')}
              </label>
            ))}
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field
            label="Budget per run (USD)"
            help="Estimated before the run; stops mid run when reached."
          >
            <input
              type="number"
              min={0}
              step="0.01"
              className="input"
              value={policies.budget_usd_per_run ?? ''}
              onChange={(e) =>
                setPolicy(
                  'budget_usd_per_run',
                  e.target.value === '' ? undefined : Number(e.target.value),
                )
              }
            />
          </Field>
          <Field label="Max rows per LLM step">
            <input
              type="number"
              min={1}
              className="input"
              value={policies.max_rows_per_llm_step ?? ''}
              onChange={(e) =>
                setPolicy(
                  'max_rows_per_llm_step',
                  e.target.value === '' ? undefined : Number(e.target.value),
                )
              }
            />
          </Field>
        </div>
        {(custom.length > 0 || registered.length > 4) && (
          <div className="text-slate-500">
            Plugin policies:{' '}
            {custom.map((c) => (
              <span
                key={c}
                className={`mr-1 font-mono ${registered.includes(c) ? '' : 'text-red-700'}`}
              >
                {c}
              </span>
            ))}
            {custom.length === 0 && 'none configured'}. Edit their config in pipeline.yaml.
          </div>
        )}
      </div>
      <div>
        <div className="mb-1 flex items-center gap-2">
          <div className="panel-title flex-1">Results</div>
          <select
            className="input w-auto py-0.5 text-[12px]"
            value={run?.run_id ?? ''}
            onChange={(e) => setRunId(e.target.value)}
          >
            {runs.map((r) => (
              <option key={r.run_id} value={r.run_id}>
                {r.run_id} ({r.mode})
              </option>
            ))}
          </select>
        </div>
        {results.length === 0 ? (
          <div className="text-slate-500">
            {run
              ? 'No policy results recorded for this run.'
              : 'Run the pipeline to see policy results.'}
          </div>
        ) : (
          <table className="w-full" data-testid="policy-results">
            <thead className="text-left text-slate-500">
              <tr>
                <th>policy</th>
                <th>phase</th>
                <th>step</th>
                <th>decision</th>
                <th className="text-right">count</th>
                <th>reason</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r, i) => (
                <tr key={i} className="border-t border-slate-100">
                  <td className="font-mono">{r.policy}</td>
                  <td>{r.phase}</td>
                  <td>{r.stepId ?? ''}</td>
                  <td>
                    <span
                      className={`badge ${r.decision === 'block' ? 'bg-red-100 text-red-800' : r.decision === 'transform' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}
                    >
                      {r.decision}
                    </span>
                  </td>
                  <td className="text-right">
                    {r.count ?? ''}
                    {r.maskedCount ? ` (${r.maskedCount} masked)` : ''}
                  </td>
                  <td className="text-slate-600">{r.reason ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
