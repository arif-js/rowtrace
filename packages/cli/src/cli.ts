import { Command, CommanderError, Option } from 'commander';
import { errorMessage, ROWTRACE_VERSION } from '@rowtrace/core';
import { CliProject, type CliEnv } from './project.js';
import { loadRegistry, pluginList } from './plugins.js';
import { allowedDirs } from './project.js';
import { validateCommand } from './commands/validate.js';
import { planCommand } from './commands/plan.js';
import { runCommand } from './commands/run.js';
import { approveCommand } from './commands/approve.js';
import { reportCommand } from './commands/report.js';

const ENV_HELP = `
Environment:
  ANTHROPIC_API_KEY                     key for the anthropic provider
  OPENAI_API_KEY                        key for the openai provider
  ROWTRACE_OPENAI_COMPATIBLE_BASE_URL   base URL for openai-compatible (default http://localhost:11434/v1)
  ROWTRACE_OPENAI_COMPATIBLE_API_KEY    optional key for openai-compatible
  ROWTRACE_APPROVER                     default name for "rowtrace approve"
  ROWTRACE_PLUGINS                      plugin modules to load, comma separated
  ROWTRACE_ALLOWED_DIRS                 extra folders SQL and sources may read (default: project folder only)

Keys are read from the environment only and are never written to .rowtrace/, exports or logs.
`;

/** Runs the CLI and returns the exit code. Everything outside comes in through `env`. */
export async function main(argv: string[], env: CliEnv): Promise<number> {
  let code = 0;
  const registryFor = (o: { plugins?: string[] }) =>
    loadRegistry(pluginList(o.plugins, env.env), env.cwd);
  const withProject = async (
    file: string | undefined,
    o: { plugins?: string[] },
    fn: (p: CliProject) => Promise<number>,
  ) => {
    const project = new CliProject(file, env.cwd, await registryFor(o));
    project.extraDirs = allowedDirs(env.env);
    try {
      code = await fn(project);
    } finally {
      await project.close();
    }
  };

  const program = new Command()
    .name('rowtrace')
    .description('Local-first data pipelines with governed LLM steps.')
    .version(ROWTRACE_VERSION)
    .exitOverride()
    .configureOutput({ writeOut: env.stdout, writeErr: env.stderr })
    .addHelpText('after', ENV_HELP);

  program
    .command('validate')
    .description('check pipeline.yaml for errors')
    .argument('[pipeline]', 'pipeline file or folder', 'pipeline.yaml')
    .option('--no-data', 'skip column checks against the data files')
    .action(async (file: string, o: { data?: boolean; plugins?: string[] }) => {
      code = await validateCommand(file, env, { ...o, registry: await registryFor(o) });
    });

  program
    .command('plan')
    .description('show which steps are stale, why, and the estimated LLM cost')
    .argument('[pipeline]', 'pipeline file or folder', 'pipeline.yaml')
    .option('--allow-draft', 'treat draft LLM steps as runnable')
    .action(async (file: string, o: { allowDraft?: boolean; plugins?: string[] }) =>
      withProject(file, o, (p) => planCommand(p, env, o)),
    );

  program
    .command('run')
    .description('run stale steps (exit code 2 when blocked by a policy or an unapproved step)')
    .argument('[pipeline]', 'pipeline file or folder', 'pipeline.yaml')
    .option('--step <id>', 'run one step and its stale upstream steps')
    .option('--allow-draft', 'allow draft LLM steps (the run is marked non-production)')
    .option('--preview', 'preview --step on a sample (results never flow downstream)')
    .addOption(
      new Option('--sample-size <n>', 'rows for --preview').argParser((v) => parseInt(v, 10)),
    )
    .option(
      '--out <dir>',
      'folder for export files and the audit report (default: exports/ next to pipeline.yaml)',
    )
    .option('-q, --quiet', 'only print the summary')
    .action(async (file: string, o) => withProject(file, o, (p) => runCommand(p, env, o)));

  program
    .command('approve')
    .description('approve an LLM step: records name, time, note and signature in pipeline.yaml')
    .argument('<step-id>')
    .argument('[pipeline]', 'pipeline file or folder', 'pipeline.yaml')
    .option('--by <name>', 'approver name')
    .option('--note <text>', 'approval note')
    .action(
      async (stepId: string, file: string, o: { by?: string; note?: string; plugins?: string[] }) =>
        withProject(file, o, (p) => approveCommand(p, env, stepId, o)),
    );

  program
    .command('report')
    .description('write the audit report for a run (default: the latest)')
    .argument('[run-id]', 'run id, or "latest"')
    .option('-p, --pipeline <file>', 'pipeline file or folder', 'pipeline.yaml')
    .option('--out <dir>', 'output folder (default .rowtrace/reports)')
    .addOption(
      new Option('--format <f>', 'output format')
        .choices(['html', 'json', 'both', 'stdout'])
        .default('both'),
    )
    .action(
      async (
        runId: string | undefined,
        o: { pipeline: string; out?: string; format: string; plugins?: string[] },
      ) => withProject(o.pipeline, o, (p) => reportCommand(p, env, runId, o)),
    );

  // every command accepts --plugins
  for (const cmd of program.commands)
    cmd.option(
      '--plugins <module>',
      'plugin module to load (repeatable; also ROWTRACE_PLUGINS, comma separated)',
      (v: string, prev: string[] = []) => [...prev, v],
    );

  try {
    await program.parseAsync(argv, { from: 'user' });
    return code;
  } catch (e) {
    if (e instanceof CommanderError) return e.exitCode;
    env.stderr(`error: ${errorMessage(e)}\n`);
    return 1;
  }
}
