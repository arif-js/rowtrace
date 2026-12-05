import { z } from 'zod';
import {
  exportStepSchema,
  sourceStepSchema,
  sqlStepSchema,
  transformStepSchema,
  type ExportStep,
  type FileFormat,
  type SourceStep,
  type SqlStep,
  type TransformStep,
} from '../spec/schema.js';
import type { SourceTypeDefinition, StepTypeDefinition } from '../plugins/types.js';
import { checkSelectOnly } from '../util/sql.js';
import { RowtraceError } from '../util/errors.js';
import { compileTransform, transformJoinInputs } from './transform-compile.js';
import { sqlLineage } from '../lineage/sql.js';

/** Parser level check that the query is a single SELECT. Skipped when the engine cannot parse SQL. */
async function parserCheck(engine: import('../engine/types.js').Engine, sql: string) {
  try {
    await engine.serializeSql(sql);
  } catch (e) {
    if (e instanceof RowtraceError && e.code === 'engine.extension') return;
    throw e;
  }
}

export function inferFormat(path: string): FileFormat | undefined {
  const lower = path.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.csv.gz')) return 'csv';
  if (lower.endsWith('.parquet') || lower.endsWith('.pq')) return 'parquet';
  if (lower.endsWith('.json') || lower.endsWith('.jsonl') || lower.endsWith('.ndjson'))
    return 'json';
  return undefined;
}

const fileSourceConfig = z.object({
  path: z.string().min(1, 'path is required'),
  format: z.enum(['csv', 'parquet', 'json']).optional(),
  options: z.record(z.string(), z.unknown()).optional(),
});

export const fileSourceType: SourceTypeDefinition<z.infer<typeof fileSourceConfig>> = {
  source: 'file',
  label: 'File (CSV, Parquet, JSON)',
  schema: fileSourceConfig,
  async load({ engine, table, config, resolveFile }) {
    const format = config.format ?? inferFormat(config.path);
    if (!format)
      throw new RowtraceError(
        `cannot tell the format of ${config.path}; set format: csv, parquet or json`,
        'source.format',
      );
    await engine.registerFile(table, await resolveFile(config.path), format, config.options);
  },
  async hash({ config, hashFile }) {
    return hashFile(config.path);
  },
};

export const sourceStepType: StepTypeDefinition<z.infer<typeof sourceStepSchema>> = {
  type: 'source',
  label: 'Source',
  icon: 'file',
  description: 'Registers a data file as a table.',
  schema: sourceStepSchema,
  requiresOutput: true,
  maxInputs: 0,
  fields: [
    { key: 'path', label: 'File path', kind: 'text', required: true },
    { key: 'format', label: 'Format', kind: 'select', options: ['csv', 'parquet', 'json'] },
  ],
  validate(step, _pipeline) {
    const issues = [];
    if (!step.path && (step.source ?? 'file') === 'file') {
      issues.push({
        path: 'path',
        stepId: step.id,
        severity: 'error' as const,
        message: `source step "${step.id}" needs a path`,
      });
    }
    return issues;
  },
  async execute(ctx) {
    const step = ctx.step as SourceStep;
    const sourceType = ctx.services.registry.getSourceType(step.source ?? 'file');
    if (!sourceType)
      throw new RowtraceError(`unknown source type ${step.source}`, 'source.unknown');
    const {
      id: _i,
      type: _t,
      inputs: _in,
      output: _o,
      source: _s,
      ui: _u,
      description: _d,
      ...config
    } = step;
    const parsed = sourceType.schema.parse(config);
    await sourceType.load({
      engine: ctx.engine,
      table: ctx.outputTable!,
      config: parsed,
      resolveFile: ctx.resolveFile,
    });
    return { rowCount: await ctx.engine.rowCount(ctx.outputTable!) };
  },
  async lineage({ outputColumns, step }) {
    const columns: Record<string, import('../lineage/types.js').ColumnLineage> = {};
    for (const c of outputColumns)
      columns[c.name] = {
        column: c.name,
        kind: 'source',
        sources: [],
        detail: String((step as SourceStep).path ?? ''),
      };
    return { columns, partial: false };
  },
};

export const sqlStepType: StepTypeDefinition<z.infer<typeof sqlStepSchema>> = {
  type: 'sql',
  label: 'SQL',
  icon: 'database',
  description: 'Runs a SELECT over the inputs and stores the result.',
  schema: sqlStepSchema,
  requiresOutput: true,
  minInputs: 1,
  fields: [{ key: 'sql', label: 'SQL', kind: 'code', language: 'sql', required: true }],
  validate(step) {
    const problem = checkSelectOnly(step.sql);
    return problem ? [{ path: 'sql', stepId: step.id, severity: 'error', message: problem }] : [];
  },
  compileSql(step) {
    return step.sql.trim().replace(/;\s*$/, '');
  },
  async execute(ctx) {
    const step = ctx.step as SqlStep;
    const problem = checkSelectOnly(step.sql);
    if (problem) throw new RowtraceError(problem, 'sql.not_select');
    const sql = step.sql.trim().replace(/;\s*$/, '');
    await parserCheck(ctx.engine, sql); // only SELECT statements serialize
    await ctx.engine.createTable(ctx.outputTable!, sql);
    return { rowCount: await ctx.engine.rowCount(ctx.outputTable!) };
  },
  async lineage(ctx) {
    return sqlLineage(ctx, (ctx.step as SqlStep).sql);
  },
};

export const transformStepType: StepTypeDefinition<z.infer<typeof transformStepSchema>> = {
  type: 'transform',
  label: 'Transform',
  icon: 'wand',
  description:
    'Visual operations (filter, select, rename, formula, join, group, sort, limit, dedupe) compiled to SQL.',
  schema: transformStepSchema,
  requiresOutput: true,
  minInputs: 1,
  validate(step) {
    const issues = [];
    for (const name of transformJoinInputs(step.ops)) {
      if (!step.inputs.includes(name)) {
        issues.push({
          path: 'ops',
          stepId: step.id,
          severity: 'error' as const,
          message: `join dataset "${name}" must also be listed in inputs`,
        });
      }
    }
    for (const op of step.ops) {
      for (const expr of 'filter' in op
        ? [op.filter]
        : 'formula' in op
          ? Object.values(op.formula)
          : []) {
        const problem = checkSelectOnly(`SELECT ${expr}`);
        if (problem)
          issues.push({
            path: 'ops',
            stepId: step.id,
            severity: 'error' as const,
            message: `expression "${expr}": ${problem}`,
          });
      }
    }
    return issues;
  },
  compileSql(step) {
    return compileTransform(step.inputs[0]!, step.ops);
  },
  async execute(ctx) {
    const step = ctx.step as TransformStep;
    const sql = compileTransform(step.inputs[0]!, step.ops);
    await parserCheck(ctx.engine, sql);
    await ctx.engine.createTable(ctx.outputTable!, sql);
    return { rowCount: await ctx.engine.rowCount(ctx.outputTable!) };
  },
  async lineage(ctx) {
    const step = ctx.step as TransformStep;
    return sqlLineage(ctx, compileTransform(step.inputs[0]!, step.ops));
  },
};

export const exportStepType: StepTypeDefinition<z.infer<typeof exportStepSchema>> = {
  type: 'export',
  label: 'Export',
  icon: 'download',
  description:
    'Writes a dataset as CSV, Parquet or JSON (download in the browser, file on disk in the CLI).',
  schema: exportStepSchema,
  requiresOutput: false,
  minInputs: 1,
  maxInputs: 1,
  fields: [
    { key: 'format', label: 'Format', kind: 'select', options: ['csv', 'parquet', 'json'] },
    { key: 'path', label: 'File name', kind: 'text' },
  ],
  async execute(ctx) {
    const step = ctx.step as ExportStep;
    const input = step.inputs[0]!;
    const table = ctx.inputTables[input]!;
    const format = step.format ?? 'csv';
    const bytes = await ctx.engine.exportTable(table, format);
    const name = step.path ?? `${input}.${format}`;
    const where = await ctx.writeArtifact(name, bytes, format);
    return { rowCount: await ctx.engine.rowCount(table), artifacts: [where] };
  },
};
