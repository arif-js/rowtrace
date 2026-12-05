import type { PolicyResult, RunRecord } from '@rowtrace/core';
import { useApp } from '../../app/store';
import { Empty, formatCost, formatNumber } from '../../lib/ui';

function totals(r: RunRecord): Record<string, unknown> {
  try {
    return JSON.parse(r.totals_json) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function RunsTab() {
  const { runs, auditReport } = useApp();
  if (!runs.length)
    return <Empty title="No runs yet">Runs, previews and their audit reports appear here.</Empty>;
  return (
    <div className="h-full overflow-auto">
      <table className="w-full text-[12px]" data-testid="runs-table">
        <thead className="sticky top-0 bg-slate-50 text-left text-slate-600">
          <tr>
            <th className="px-2 py-1">run</th>
            <th className="px-2 py-1">started</th>
            <th className="px-2 py-1">mode</th>
            <th className="px-2 py-1">status</th>
            <th className="px-2 py-1">steps</th>
            <th className="px-2 py-1 text-right">LLM calls</th>
            <th className="px-2 py-1 text-right">cache hits</th>
            <th className="px-2 py-1 text-right">cost</th>
            <th className="px-2 py-1">audit</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => {
            const t = totals(r);
            return (
              <tr key={r.run_id} className="border-b border-slate-100">
                <td className="px-2 py-1 font-mono">{r.run_id}</td>
                <td className="px-2 py-1">{r.started_at.replace('T', ' ').slice(0, 19)}</td>
                <td className="px-2 py-1">
                  {r.mode}
                  {r.allow_draft && r.mode === 'full' ? (
                    <span className="badge ml-1 bg-amber-100 text-amber-800">non-production</span>
                  ) : null}
                </td>
                <td className="px-2 py-1">
                  <span
                    className={`badge ${r.status === 'ok' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}
                  >
                    {r.status}
                  </span>
                </td>
                <td className="px-2 py-1">{r.steps_run.join(', ')}</td>
                <td className="px-2 py-1 text-right">{formatNumber(t.llm_calls as number)}</td>
                <td className="px-2 py-1 text-right">{formatNumber(t.cache_hits as number)}</td>
                <td className="px-2 py-1 text-right">
                  {formatCost(t.cost_usd as number)}
                  {(t.cost_unknown_calls as number) ? ' +?' : ''}
                </td>
                <td className="px-2 py-1">
                  <button
                    className="text-sky-700 hover:underline"
                    onClick={() => void auditReport(r.run_id, 'html')}
                  >
                    HTML
                  </button>{' '}
                  ·{' '}
                  <button
                    className="text-sky-700 hover:underline"
                    onClick={() => void auditReport(r.run_id, 'json')}
                  >
                    JSON
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function parsePolicyResults(r: RunRecord | undefined): PolicyResult[] {
  if (!r) return [];
  try {
    return JSON.parse(r.policy_results_json) as PolicyResult[];
  } catch {
    return [];
  }
}
