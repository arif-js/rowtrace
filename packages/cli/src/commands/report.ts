import { mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { buildAuditReport, renderAuditHtml } from '@rowtrace/core';
import type { CliEnv, CliProject } from '../project.js';

export async function reportCommand(
  project: CliProject,
  env: CliEnv,
  runId: string | undefined,
  opts: { out?: string; format?: string },
): Promise<number> {
  const runs = await project.store.listRuns();
  if (!runs.length) {
    env.stderr('no runs recorded yet\n');
    return 1;
  }
  const run =
    runId && runId !== 'latest'
      ? runs.find((r) => r.run_id === runId || r.run_id.endsWith(runId))
      : runs[runs.length - 1];
  if (!run) {
    env.stderr(
      `run ${runId} not found. Recent runs:\n${runs
        .slice(-10)
        .map((r) => `  ${r.run_id} ${r.mode} ${r.status}`)
        .join('\n')}\n`,
    );
    return 1;
  }
  const report = buildAuditReport({
    pipeline: project.pipeline,
    registry: project.registry,
    run,
    calls: await project.store.listCalls({ runId: run.run_id }),
    state: await project.store.loadRunState(),
  });
  const format = opts.format ?? 'both';
  if (format === 'stdout') {
    env.stdout(JSON.stringify(report, null, 2) + '\n');
    return 0;
  }
  const outDir = opts.out ? join(env.cwd, opts.out) : join(project.stateDir, 'reports');
  await mkdir(outDir, { recursive: true });
  const base = join(outDir, `audit-${run.run_id}`);
  if (format === 'json' || format === 'both')
    await writeFile(`${base}.json`, JSON.stringify(report, null, 2));
  if (format === 'html' || format === 'both')
    await writeFile(`${base}.html`, renderAuditHtml(report));
  env.stdout(`wrote ${relative(env.cwd, base)}.${format === 'both' ? '{html,json}' : format}\n`);
  return 0;
}
