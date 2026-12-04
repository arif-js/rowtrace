import { canonicalJson } from '../util/canonical.js';
import { sha256 } from '../util/sha256.js';
import type { Pipeline, StepSpec } from '../spec/schema.js';

export { sha256 } from '../util/sha256.js';
export { canonicalJson } from '../util/canonical.js';

/** Fields that never affect a step's result and are excluded from its content hash. */
export const NON_SEMANTIC_STEP_FIELDS = ['description', 'ui', 'approval'] as const;

export function hashValue(value: unknown): string {
  return sha256(canonicalJson(value));
}

/** Hash of a step definition alone (no inputs). */
export function stepDefinitionHash(step: StepSpec): string {
  const copy: Record<string, unknown> = { ...step };
  for (const f of NON_SEMANTIC_STEP_FIELDS) delete copy[f];
  return hashValue(copy);
}

/**
 * Content hash of a step: its definition plus the hashes of its input datasets, in order.
 * Unchanged definition + unchanged inputs = unchanged hash = nothing to rerun.
 */
export function stepContentHash(step: StepSpec, inputHashes: string[]): string {
  return hashValue({ definition: stepDefinitionHash(step), inputs: inputHashes });
}

/** Hash for a file-backed source: content hash plus how it is parsed. */
export function sourceContentHash(
  fileHash: string,
  format: string | undefined,
  options: unknown,
): string {
  return hashValue({ file: fileHash, format: format ?? null, options: options ?? null });
}

/** Hash for the whole pipeline definition (used in run records and audit reports). */
export function pipelineHash(pipeline: Pipeline): string {
  return hashValue(pipeline);
}

/** Stable hash of a data row (column order independent). */
export function rowHash(row: Record<string, unknown>): string {
  return hashValue(row);
}
