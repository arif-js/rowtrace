import { useState } from 'react';
import { planSummary } from '@rowtrace/core';
import { useApp } from './store';
import { formatCost, Icon } from '../lib/ui';

export function TopBar() {
  const {
    doc,
    plan,
    run,
    runAll,
    cancelRun,
    closeProject,
    exportZip,
    setSettingsOpen,
    issues,
    updateDoc,
    runs,
    auditReport,
    pipeline,
  } = useApp();
  const [menu, setMenu] = useState<null | 'export'>(null);
  const summary = plan ? planSummary(plan) : null;
  const errors = issues.filter((i) => i.severity === 'error').length;
  const lastFull = runs.find((r) => r.mode === 'full');
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3">
      <button
        className="btn btn-ghost px-1.5"
        onClick={closeProject}
        title="All projects"
        aria-label="All projects"
      >
        <img src="./favicon.svg" alt="" className="h-5 w-5" />
      </button>
      <input
        className="w-56 rounded border border-transparent px-1.5 py-0.5 font-semibold hover:border-slate-300 focus:border-sky-500 focus:outline-none"
        value={doc?.name ?? ''}
        aria-label="Project name"
        onChange={(e) => updateDoc((d) => ({ ...d, name: e.target.value }))}
      />
      {summary && (
        <div
          className="ml-2 flex items-center gap-2 text-[12px] text-slate-500"
          data-testid="plan-summary"
        >
          <span>{summary.fresh} fresh</span>
          <span className={summary.stale ? 'text-amber-700' : ''}>{summary.stale} stale</span>
          <span className={summary.blocked ? 'text-slate-800' : ''}>{summary.blocked} blocked</span>
        </div>
      )}
      {errors > 0 && (
        <span className="badge bg-red-100 text-red-800">
          {errors} error{errors > 1 ? 's' : ''} in pipeline
        </span>
      )}
      <div className="flex-1" />
      <div className="text-[12px] text-slate-500" data-testid="run-status">
        {run.running ? (
          <span className="text-sky-700">
            {run.mode === 'preview' ? 'Previewing' : 'Running'}... cost so far{' '}
            {formatCost(run.costUsd)}
          </span>
        ) : lastFull ? (
          <span>
            last run {lastFull.status} · {formatCost(JSON.parse(lastFull.totals_json).cost_usd)}
          </span>
        ) : null}
      </div>
      {run.running ? (
        <button className="btn btn-danger" onClick={cancelRun}>
          <Icon name="stop" /> Cancel
        </button>
      ) : (
        <button
          className="btn btn-primary"
          onClick={() => void runAll()}
          disabled={!pipeline}
          title="Run all stale steps (Ctrl+Shift+Enter)"
          data-testid="run-all"
        >
          <Icon name="play" /> Run all
        </button>
      )}
      <div className="relative">
        <button
          className="btn"
          onClick={() => setMenu(menu === 'export' ? null : 'export')}
          data-testid="export-menu"
        >
          <Icon name="download" /> Export
        </button>
        {menu === 'export' && (
          <div
            className="absolute right-0 top-8 z-30 w-64 rounded-md border border-slate-200 bg-white py-1 shadow-lg"
            onMouseLeave={() => setMenu(null)}
          >
            <MenuItem onClick={() => void exportZip(true)}>
              Project zip (with call log and cache)
            </MenuItem>
            <MenuItem onClick={() => void exportZip(false)}>
              Project zip (pipeline and data only)
            </MenuItem>
            <div className="my-1 border-t border-slate-100" />
            <MenuItem
              disabled={!lastFull}
              onClick={() => lastFull && void auditReport(lastFull.run_id, 'html')}
            >
              Audit report of last run (HTML)
            </MenuItem>
            <MenuItem
              disabled={!lastFull}
              onClick={() => lastFull && void auditReport(lastFull.run_id, 'json')}
            >
              Audit report of last run (JSON)
            </MenuItem>
            <div className="px-3 py-1 text-[11px] text-slate-400">
              Datasets: use the download button in the data preview.
            </div>
          </div>
        )}
      </div>
      <button className="btn" onClick={() => setSettingsOpen(true)} data-testid="open-settings">
        <Icon name="settings" /> Settings
      </button>
    </header>
  );
}

function MenuItem({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      className="block w-full px-3 py-1.5 text-left hover:bg-slate-50 disabled:text-slate-300"
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
