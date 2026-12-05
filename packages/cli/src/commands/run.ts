import { join, relative } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  buildAuditReport,
  renderAuditHtml,
  runPipeline,
  type RunEvent,
  type RunRecord,
} from '@rowtrace/core';
import type { CliEnv, CliProject } from '../project.js';
import { fmtCost } from './format.js';

export interface RunFlags {
  step?: string;
  allowDraft?: boolean;
  preview?: boolean;
  out?: string;
  sampleSize?: number;
  quiet?: boolean;
}

/** Exit codes: 0 ok, 1 failed, 2 blocked (unapproved steps or a policy), 130 cancelled. */
export function exitCodeFor(status: RunRecord['status']): number {
  return status === 'ok' ? 0 : status === 'blocked' ? 2 : status === 'cancelled' ? 130 : 1;
}

export async function runCommand(
  project: CliProject,
  env: CliEnv,
  flags: RunFlags,
): Promise<number> {
  if (flags.preview && !flags.step) {
    env.stderr('--preview needs --step <id>\n');
    return 1;
  }
  // Ctrl+C cancels the run cleanly: the in-flight call stops and the run ends `cancelled` (130).
  const abort = new AbortController();
  const onSigint = () => {
    env.stderr('\ncancelling... (press Ctrl+C again to exit immediately)\n');
    abort.abort();
  };
  process.once('SIGINT', onSigint);
  try {
    return await runOnce(project, env, flags, abort.signal);
  } finally {
    process.off('SIGINT', onSigint);
  }
}

async function runOnce(
  project: CliProject,
  env: CliEnv,
  flags: RunFlags,
  signal: AbortSignal,
): Promise<number> {
  const outDir = flags.out ? join(env.cwd, flags.out) : join(project.root, 'exports');
  const log = (s: string) => !flags.quiet && env.stderr(s);
  let lastProgress = 0;
  const onEvent = (e: RunEvent) => {
    switch (e.type) {
      case 'run_started':
        log(
          `run ${e.runId} (${e.mode}): ${e.steps.length ? e.steps.join(', ') : 'nothing to do'}\n`,
        );
        break;
      case 'step_progress': {
        const now = Date.now();
        if (now - lastProgress > 1000 || e.rowsDone === e.rowsTotal) {
          lastProgress = now;
          log(
            `  ${e.stepId}: ${e.rowsDone}/${e.rowsTotal} rows (${e.rowsCached} cached, ${e.failures} failed) ${fmtCost(e.costUsd)}\n`,
          );
        }
        break;
      }
      case 'step_finished':
        log(
          `  ${e.status === 'done' ? 'ok  ' : e.status.padEnd(4)} ${e.stepId}${e.rowCount !== undefined ? ` ${e.rowCount} rows` : ''} ${(e.durationMs / 1000).toFixed(1)}s${e.error ? `\n       ${e.error}` : ''}\n`,
        );
        break;
      case 'policy':
        if (e.decision === 'block')
          log(`  policy ${e.policy} blocked${e.stepId ? ` ${e.stepId}` : ''}: ${e.reason ?? ''}\n`);
        break;
      case 'log':
        if (e.level !== 'info') log(`  ${e.level}: ${e.message}\n`);
        break;
    }
  };

  const outcome = await runPipeline({
    ...project.runOptions(env, outDir),
    mode: flags.preview ? 'preview' : 'full',
    ...(flags.step ? { target: flags.step } : {}),
    ...(flags.allowDraft ? { allowDraft: true } : {}),
    ...(flags.sampleSize ? { sampleSize: flags.sampleSize } : {}),
    signal,
    onEvent,
  });
  const run = outcome.run;
  for (const r of outcome.blockedReasons) env.stderr(`blocked: ${r}\n`);

  const totals = JSON.parse(run.totals_json) as Record<string, number>;
  env.stdout(
    `${run.status.toUpperCase()} ${run.run_id}: ${run.steps_run.length} step(s), ${totals.llm_calls ?? 0} LLM call(s), ${totals.cache_hits ?? 0} cache hit(s), ${fmtCost(totals.cost_usd)}${totals.cost_unknown_calls ? ` + ${totals.cost_unknown_calls} call(s) of unknown cost` : ''}\n`,
  );
  if (run.allow_draft && run.mode === 'full')
    env.stdout(
      'note: draft LLM steps were allowed; this run is marked non-production in its audit report\n',
    );

  if (run.steps_run.length || run.status !== 'ok') {
    const report = buildAuditReport({
      pipeline: project.pipeline,
      registry: project.registry,
      run,
      calls: await project.store.listCalls({ runId: run.run_id }),
      state: await project.store.loadRunState(),
    });
    await mkdir(outDir, { recursive: true });
    const base = join(outDir, `audit-${run.run_id}`);
    await writeFile(`${base}.json`, JSON.stringify(report, null, 2));
    await writeFile(`${base}.html`, renderAuditHtml(report));
    env.stdout(`audit report: ${relative(env.cwd, base)}.html (and .json)\n`);
  }
  return exitCodeFor(run.status);
}
