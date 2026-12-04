import type { Pipeline, LlmStep } from './schema.js';
import type { Engine, FileRef } from '../engine/types.js';
import type { PluginRegistry, ValidationIssue } from '../plugins/types.js';
import { buildGraph } from '../graph/index.js';
import { extractPlaceholders } from './template.js';
import { llmOutputColumns } from '../llm/step.js';
import { inferFormat } from '../steps/builtin.js';
import { createTableSql, quoteIdent } from '../util/sql.js';
import { errorMessage } from '../util/errors.js';

/**
 * Checks column references against real data: loads each source, derives every SQL and
 * transform output schema with a zero-row query, and checks LLM placeholders and row keys.
 * Use a scratch engine: tables are created under the dataset names.
 */
export async function checkPipelineColumns(opts: {
  pipeline: Pipeline;
  registry: PluginRegistry;
  engine: Engine;
  resolveFile(path: string): Promise<FileRef>;
}): Promise<ValidationIssue[]> {
  const { pipeline, registry, engine } = opts;
  const graph = buildGraph(pipeline);
  const issues: ValidationIssue[] = [];
  const known = new Set<string>();
  for (const id of graph.order) {
    const node = graph.nodes.get(id)!;
    const step = node.step;
    const stepId = node.kind === 'dataset' ? undefined : step.id;
    const path = node.kind === 'dataset' ? `datasets.${node.output}` : `steps.${step.id}`;
    const issue = (message: string) =>
      issues.push({ path, message, severity: 'error', ...(stepId ? { stepId } : {}) });
    if (!node.inputs.every((i) => known.has(i))) continue; // upstream could not be checked
    try {
      if (step.type === 'source' && typeof step.path === 'string') {
        const format = (step.format as 'csv' | undefined) ?? inferFormat(step.path) ?? 'csv';
        await engine.registerFile(
          node.output!,
          await opts.resolveFile(step.path),
          format,
          step.options as Record<string, unknown> | undefined,
        );
        known.add(node.output!);
      } else if (step.type === 'llm') {
        const llm = step as LlmStep;
        const input = await engine.getSchema(llm.inputs[0]!);
        const names = new Set(input.map((c) => c.name));
        const missing = extractPlaceholders(`${llm.prompt}\n${llm.system ?? ''}`).filter(
          (p) => !names.has(p),
        );
        if (missing.length)
          issue(
            `prompt uses unknown column(s) ${missing.map((m) => `{{${m}}}`).join(', ')}; ${llm.inputs[0]} has: ${[...names].join(', ')}`,
          );
        if (llm.row_key && !names.has(llm.row_key))
          issue(`row_key "${llm.row_key}" is not a column of ${llm.inputs[0]}`);
        if (node.output) {
          await engine.dropTable(node.output);
          await engine.query(createTableSql(node.output, [...input, ...llmOutputColumns(llm)]));
          known.add(node.output);
        }
      } else {
        const def = registry.getStepType(step.type);
        if (def?.compileSql && node.output) {
          await engine.createTable(
            node.output,
            `SELECT * FROM (${def.compileSql(step as never)}) AS ${quoteIdent('_rt_check')} LIMIT 0`,
          );
          known.add(node.output);
        }
      }
    } catch (e) {
      issue(errorMessage(e));
    }
  }
  return issues;
}
