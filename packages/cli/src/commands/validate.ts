import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import {
  checkPipelineColumns,
  createDefaultRegistry,
  formatIssues,
  parseYamlDocument,
  validatePipeline,
  type PluginRegistry,
} from '@rowtrace/core';
import { allowedDirs, CliProject, type CliEnv } from '../project.js';
import { NodeEngine } from '../engine.js';

/**
 * Static checks (schema, graph, SQL statement types), then, unless --no-data, column checks
 * against the actual data files: SQL and transform outputs are derived with zero-row queries
 * and LLM placeholders and row keys are checked against real input columns.
 */
export async function validateCommand(
  file: string | undefined,
  env: CliEnv,
  opts: { data?: boolean; registry?: PluginRegistry } = {},
): Promise<number> {
  let path: string;
  try {
    path = CliProject.locate(file, env.cwd);
  } catch (e) {
    env.stderr(`${(e as Error).message}\n`);
    return 1;
  }
  const registry = opts.registry ?? createDefaultRegistry();
  let result;
  try {
    result = validatePipeline(parseYamlDocument(readFileSync(path, 'utf8')), registry);
  } catch (e) {
    env.stderr(`${(e as Error).message}\n`);
    return 1;
  }
  if (result.warnings.length) env.stderr(formatIssues(result.warnings) + '\n');
  const errors = [...result.errors];
  if (result.ok && opts.data !== false) {
    const root = dirname(path);
    const engine = new NodeEngine(':memory:', {
      allowedDirectories: [root, ...allowedDirs(env.env)],
    });
    try {
      errors.push(
        ...(await checkPipelineColumns({
          pipeline: result.pipeline!,
          registry,
          engine,
          resolveFile: async (p) => ({ kind: 'path', path: isAbsolute(p) ? p : join(root, p) }),
        })),
      );
    } finally {
      await engine.close();
    }
  }
  if (errors.length) {
    env.stderr(formatIssues(errors) + '\n');
    env.stderr(`\n${errors.length} error(s) in ${path}\n`);
    return 1;
  }
  const p = result.pipeline!;
  env.stdout(
    `${path} is valid: ${Object.keys(p.datasets).length} dataset(s), ${p.steps.length} step(s)\n`,
  );
  return 0;
}
