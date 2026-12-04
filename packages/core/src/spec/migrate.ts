import { CURRENT_SPEC_VERSION } from './schema.js';
import { isPlainObject } from '../util/canonical.js';
import { RowtraceError } from '../util/errors.js';

/**
 * Each entry upgrades a document from version `n` to `n + 1`. When the spec changes, add a
 * function here and bump CURRENT_SPEC_VERSION. Documents are plain parsed YAML objects.
 */
export const migrations: Record<number, (doc: Record<string, unknown>) => Record<string, unknown>> =
  {};

export interface MigrationResult {
  document: Record<string, unknown>;
  fromVersion: number;
  toVersion: number;
  warnings: string[];
}

export function migratePipeline(input: unknown): MigrationResult {
  if (!isPlainObject(input)) {
    throw new RowtraceError('pipeline must be a YAML mapping at the top level', 'spec.invalid');
  }
  const warnings: string[] = [];
  let doc: Record<string, unknown> = { ...input };
  let version = doc.version;
  if (version === undefined) {
    warnings.push(`version is missing; assuming version ${CURRENT_SPEC_VERSION}`);
    version = CURRENT_SPEC_VERSION;
  }
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new RowtraceError(
      `version must be a positive integer, got ${JSON.stringify(version)}`,
      'spec.version',
    );
  }
  if (version > CURRENT_SPEC_VERSION) {
    throw new RowtraceError(
      `pipeline version ${version} is newer than this rowtrace supports (${CURRENT_SPEC_VERSION}); upgrade rowtrace`,
      'spec.version',
    );
  }
  const fromVersion = version;
  while (version < CURRENT_SPEC_VERSION) {
    const step = migrations[version];
    if (!step) throw new RowtraceError(`no migration from version ${version}`, 'spec.version');
    doc = step(doc);
    version++;
    warnings.push(`migrated from version ${version - 1} to ${version}`);
  }
  doc.version = version;
  return { document: doc, fromVersion, toVersion: version, warnings };
}
