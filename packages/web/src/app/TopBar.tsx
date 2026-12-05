import { useState } from 'react';
import { planSummary } from '@rowtrace/core';
import { useApp } from './store';
import { dotClass, formatCost, Icon, Logo } from '../lib/ui';

function totals(run: { totals_json: string }): { cost_usd?: number } {
  try {
    return JSON.parse(run.totals_json) as { cost_usd?: number };
  } catch {
    return {};
  }
}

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
    <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-line bg-white px-4">
      <button
        className="-ml-1.5 flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-paper"
        onClick={closeProject}
        title="All projects"
        aria-label="All projects"
      >
        <Logo />
        <span className="text-[15px] font-semibold tracking-[-0.03em]">rowtrace</span>
      </button>
      <span className="text-[18px] font-light text-line-strong" aria-hidden="true">
        /
      </span>
      <input
        className="h-[30px] w-52 rounded-lg border border-transparent bg-transparent px-2 font-medium hover:border-line focus:border-cobalt focus:outline-none"
        value={doc?.name ?? ''}
        aria-label="Project name"
        onChange={(e) => updateDoc((d) => ({ ...d, name: e.target.value }))}
      />
      {summary && (
        <div
          className="ml-1 flex items-center gap-0.5 rounded-full bg-paper p-[3px] text-[12px]"
          data-testid="plan-summary"
        >
          <PlanPill dot={dotClass('fresh')} active>
            {summary.fresh} fresh
          </PlanPill>
          <PlanPill dot={dotClass('stale')} active={summary.stale > 0}>
            {summary.stale} stale
          </PlanPill>
          <PlanPill dot={dotClass('blocked')} active={summary.blocked > 0}>
            {summary.blocked} blocked
          </PlanPill>
        </div>
      )}
      {errors > 0 && (
        <span className="badge bg-bad-soft text-bad">
          {errors} error{errors > 1 ? 's' : ''} in pipeline
        </span>
      )}
      <div className="flex-1" />
      <div className="text-[12px] text-muted" data-testid="run-status">
        {run.running ? (
          <span className="text-cobalt-dark">
            {run.mode === 'preview' ? 'Previewing' : 'Running'}... cost so far{' '}
            {formatCost(run.costUsd)}
          </span>
        ) : lastFull ? (
          <span>
            Last run {lastFull.status} · {formatCost(totals(lastFull).cost_usd ?? 0)}
          </span>
        ) : null}
      </div>
      <div className="relative">
        <button
          className="btn"
          onClick={() => setMenu(menu === 'export' ? null : 'export')}
          aria-haspopup="menu"
          aria-expanded={menu === 'export'}
          data-testid="export-menu"
        >
          <Icon name="download" /> Export
          <Icon name="chevron" className="h-3 w-3 text-faint" />
        </button>
        {menu === 'export' && (
          <div
            className="absolute right-0 top-10 z-30 w-72 rounded-xl border border-line bg-white p-1 shadow-[0_12px_40px_rgba(28,27,25,.12)]"
            role="menu"
            onMouseLeave={() => setMenu(null)}
          >
            <MenuItem onClick={() => void exportZip(true)}>
              Project zip (with call log and cache)
            </MenuItem>
            <MenuItem onClick={() => void exportZip(false)}>
              Project zip (pipeline and data only)
            </MenuItem>
            <div className="my-1 border-t border-line-soft" />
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
            <div className="px-3 py-1.5 text-[11px] text-muted">
              Datasets: use the download buttons in the data preview.
            </div>
          </div>
        )}
      </div>
      <button
        className="btn btn-icon"
        onClick={() => setSettingsOpen(true)}
        title="Settings"
        aria-label="Settings"
        data-testid="open-settings"
      >
        <Icon name="settings" className="h-[15px] w-[15px]" />
      </button>
      {run.running ? (
        <button className="btn btn-danger" onClick={cancelRun}>
          <Icon name="stop" /> Cancel
        </button>
      ) : (
        <button
          className="btn btn-primary"
          onClick={() => void runAll()}
          disabled={!pipeline}
          title="Run all stale steps (Ctrl/Cmd+Shift+Enter)"
          data-testid="run-all"
        >
          <Icon name="play" className="h-3 w-3" /> Run all
          <span className="ml-0.5 font-mono text-[10px] opacity-75">⇧⌘↵</span>
        </button>
      )}
    </header>
  );
}

function PlanPill({
  children,
  dot,
  active,
}: {
  children: React.ReactNode;
  dot: string;
  active?: boolean;
}) {
  return (
    <span
      className={`flex items-center gap-1.5 rounded-full px-2.5 py-[3px] ${active ? 'bg-white text-ink shadow-[0_1px_2px_rgba(28,27,25,.06)]' : 'text-muted'}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
      {children}
    </span>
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
      role="menuitem"
      className="block w-full rounded-lg px-3 py-1.5 text-left hover:bg-paper disabled:text-faint disabled:hover:bg-transparent"
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
