import { estimateLlmStep, planRun, planSummary, displayId, type LlmStep } from '@rowtrace/core';
import type { CliEnv, CliProject } from '../project.js';
import { hashFile } from '../node-fs.js';
import { fmtCost } from './format.js';

export async function planCommand(
  project: CliProject,
  env: CliEnv,
  opts: { allowDraft?: boolean },
): Promise<number> {
  const plan = await planRun({
    pipeline: project.pipeline,
    registry: project.registry,
    engine: project.engine,
    store: project.store,
    hashFile: (p) => hashFile(project.resolvePath(p)),
    allowDraft: opts.allowDraft ?? false,
  });
  const s = planSummary(plan);
  env.stdout(
    `${project.pipeline.name}: ${s.fresh} fresh, ${s.stale} stale, ${s.blocked} blocked\n\n`,
  );
  let total = 0;
  let unknown = false;
  for (const step of plan.steps) {
    const extra = step.approval
      ? ` [${step.approval === 'changed' ? 'draft (changed since approval)' : step.approval}]`
      : '';
    env.stdout(`  ${step.status.padEnd(7)} ${displayId(step.id)} (${step.type})${extra}\n`);
    for (const r of step.reasons) env.stdout(`          - ${r.message}\n`);
    if (step.type === 'llm' && step.status !== 'fresh') {
      const spec = project.pipeline.steps.find((x) => x.id === step.id) as LlmStep;
      const input = spec.inputs[0]!;
      if (await project.engine.tableExists(input)) {
        const est = await estimateLlmStep(spec, project.engine, input, {
          cache: project.store.cache,
        });
        if (est.estimatedCostUsd === null) unknown = true;
        else total += est.estimatedCostUsd;
        env.stdout(
          `          ~ ${est.rowsToCall} of ${est.rowCount} rows to call (rest cached), up to ${fmtCost(est.estimatedCostUsd)} with ${spec.model}\n`,
        );
      } else {
        unknown = true;
        env.stdout(`          ~ cost estimate available once ${input} has been computed\n`);
      }
    }
  }
  env.stdout(
    `\nEstimated LLM cost: up to ${fmtCost(total)}${unknown ? ' (plus steps with unknown cost)' : ''}\n`,
  );
  return 0;
}
