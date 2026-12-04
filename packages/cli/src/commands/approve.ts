import { writeFileSync } from 'node:fs';
import { isMap, isSeq, parseDocument } from 'yaml';
import {
  approvalStatus,
  approveStep,
  computeSignature,
  governingSnapshot,
  parsePipeline,
  type LlmStep,
} from '@rowtrace/core';
import type { CliEnv, CliProject } from '../project.js';

/**
 * Records an approval in pipeline.yaml. The file is edited in place so comments and layout are
 * kept; only the step's `approval` block changes. Commit the change and review it in a pull
 * request for a real review gate.
 */
export async function approveCommand(
  project: CliProject,
  env: CliEnv,
  stepId: string,
  opts: { by?: string; note?: string },
): Promise<number> {
  const by = opts.by ?? env.env.ROWTRACE_APPROVER;
  if (!by?.trim()) {
    env.stderr('approve needs --by "Your Name" (or ROWTRACE_APPROVER)\n');
    return 1;
  }
  const approved = approveStep(
    project.pipeline,
    stepId,
    { by, ...(opts.note ? { note: opts.note } : {}) },
    project.registry,
  );
  const step = approved.steps.find((s) => s.id === stepId) as LlmStep;
  const approval = step.approval!;

  const doc = parseDocument(project.text);
  const steps = doc.get('steps');
  if (!isSeq(steps)) throw new Error('pipeline.yaml has no steps list');
  const node = steps.items.find(
    (it) => isMap(it) && (it.get('id', true) as { value?: unknown } | undefined)?.value === stepId,
  );
  if (!isMap(node)) throw new Error(`step ${stepId} not found in pipeline.yaml`);
  const value = doc.createNode({
    status: approval.status,
    by: approval.by,
    at: approval.at,
    ...(approval.note ? { note: approval.note } : {}),
    signature: approval.signature,
  });
  node.set('approval', value);
  const text = doc.toString({ lineWidth: 0 });

  // verify before writing: the edited file must parse and the step must now be approved
  const check = parsePipeline(text, project.registry).steps.find((s) => s.id === stepId)!;
  if (approvalStatus(check, project.registry).state !== 'approved')
    throw new Error('internal error: the approval did not verify; pipeline.yaml was not changed');
  writeFileSync(project.pipelinePath, text);
  project.ensureStateDir();
  await project.store.saveApprovalSnapshot(
    computeSignature(step, project.registry),
    governingSnapshot(step, project.registry),
  );
  project.reload();
  env.stdout(`approved ${stepId} as ${by.trim()} (${approval.signature})\n`);
  return 0;
}
