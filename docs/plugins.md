# Plugins

Everything rowtrace can do is registered in a plugin registry: step types, LLM providers,
policies and source types. The built-ins (`sql`, `transform`, `llm`, `export`; Anthropic, OpenAI,
OpenAI compatible; the four policies; CSV/Parquet/JSON files) are registered the same way as
your own.

A plugin is a function that receives the registry and helpers:

```js
export default function register(registry, { z }) {
  registry.registerPolicy({/* ... */});
  registry.registerStepType({/* ... */});
  registry.registerProvider({/* ... */});
  registry.registerSourceType({/* ... */});
}
```

`z` is the same zod instance rowtrace uses, so config schemas you write validate exactly like
built-in ones (and produce errors with paths in `rowtrace validate`).

## Loading plugins

**CLI.** Plugins are never loaded implicitly: name the modules on each command, or in an
environment variable.

```bash
rowtrace run --plugins ./plugins/keyword-policy.mjs
ROWTRACE_PLUGINS=./plugins/keyword-policy.mjs,./plugins/my-provider.mjs rowtrace run
```

A module may export the function as `default` or as `register`. Paths are relative to the
current directory; package names work too.

**Web app.** Plugins are part of the build. Add them in `packages/web/src/plugins.ts`, then
`pnpm build`:

```ts
import { z, type PluginRegistry } from '@rowtrace/core';
import registerKeywords from './my-plugins/keyword-policy';

export function registerPlugins(registry: PluginRegistry, helpers = { z }) {
  registerKeywords(registry, helpers);
}
```

The hosted app ships with the built-ins only. Load the same plugins in the web build and in the
CLI, or a project that uses them will not validate in one of them.

## Example: a keyword-blocking policy

```js
// keyword-policy.mjs
export default function register(registry, { z }) {
  registry.registerPolicy({
    id: 'blocked_keywords',
    label: 'Blocked keywords',
    description: 'Never send rows whose prompt contains one of these words.',
    schema: z.object({ words: z.array(z.string()).min(1) }),
    beforeCall({ config, prompt }) {
      const hit = config.words.find((w) => prompt.toLowerCase().includes(w.toLowerCase()));
      return hit
        ? { decision: 'block', scope: 'row', reason: 'contains "' + hit + '"' }
        : { decision: 'allow' };
    },
  });
}
```

```yaml
policies:
  blocked_keywords:
    words: [confidential, internal only]
```

Rows that match are not sent, get `<step>_status = policy_blocked`, and appear in the call log
with the reason `blocked_keywords: contains "confidential"`.

## Policies

```ts
interface PolicyDefinition<C> {
  id: string; // key under `policies:`
  label: string;
  description?: string;
  schema: ZodType<C>; // validates the config
  preRun?(ctx): (PolicyDecision & { stepId?: string })[]; // before each LLM step
  beforeCall?(ctx): PolicyDecision; // before every call
  afterCall?(ctx): void; // after every call
  finalCheck?(ctx): PolicyDecision; // when the run ends
}

type PolicyDecision =
  | { decision: 'allow'; reason?: string }
  | { decision: 'transform'; prompt: string; reason?: string }
  | { decision: 'block'; reason: string; scope?: 'row' | 'step' | 'run' };
```

- `preRun` gets `{ config, pipeline, mode, estimates, spentUsd }`. Each estimate has the step,
  row count, rows that will really be sent (after the cache), and the estimated cost.
- `beforeCall` gets `{ config, step, provider, model, prompt, row, spend }`. The prompt is the
  one after earlier policies (e.g. PII masking) ran. A `transform` replaces it.
- `afterCall` additionally gets `costUsd` and `responseText`.
- `finalCheck` gets `{ config, pipeline, totals: { costUsd, calls, models } }`.

See [policies](policies.md) for what each kind of block does.

## Providers

```ts
interface LlmProviderDefinition {
  id: string; // `provider:` in an LLM step
  label: string;
  requiresApiKey: boolean;
  models?: string[]; // suggestions in the model picker
  configFields?: FormField[]; // e.g. a base URL, shown in Settings
  complete(request: LlmRequest, ctx: { apiKey?; config; fetch }): Promise<LlmResponse>;
  estimateCost?(model: string, usage: LlmUsage): number | null; // null = unknown price
}
```

`request` has `model`, `prompt`, `system`, `params`, `jsonSchema` (when the step has an
`output_schema`) and an abort `signal`. Return `{ text, json?, usage, raw_status, latency_ms }`.
Use the `fetch` you are given (it is the browser's in the web app and Node's in the CLI) and
throw `ProviderHttpError` (exported by `@rowtrace/core`) for HTTP failures, so 429 and 5xx
responses are retried with backoff. Never log or return the API key.

## Step types

```ts
interface StepTypeDefinition<C> {
  type: string; // `type:` in pipeline.yaml
  label: string;
  icon?: string;
  description?: string;
  schema: ZodType<C>; // step-specific fields
  requiresOutput: boolean;
  minInputs?: number;
  maxInputs?: number;
  fields?: FormField[]; // builds the editor form in the web app
  governed?: boolean; // requires approval, like LLM steps
  governingFields?: string[]; // fields in the approval signature
  validate?(step, pipeline): ValidationIssue[];
  compileSql?(step): string; // SQL-backed steps: a SELECT over input dataset names
  execute(ctx: StepRunContext): Promise<StepResult>;
  lineage?(ctx: LineageContext): Promise<StepLineage>;
}
```

The easiest step type compiles to SQL: implement `compileSql`, run it with
`ctx.engine.createTable(ctx.outputTable, sql)` in `execute`, and `rowtrace validate` checks its
columns. For lineage, return `sqlLineage(ctx, compileSql(ctx.step))` (exported by
`@rowtrace/core`) from `lineage`. Steps that do something else get the engine, input table names, the output
table name, the run mode, an abort signal and `ctx.services` (registry, policies, cache, call
recording, API keys, `fetch`, sample size, the step signature and spend so far).

Step types should be deterministic: the same inputs and definition must give the same output,
or reruns and cache replays will not reproduce results.

## Source types

```ts
interface SourceTypeDefinition<C> {
  source: string; // `source:` on a dataset (default: file)
  label: string;
  schema: ZodType<C>;
  load({ engine, table, config, resolveFile }): Promise<void>;
  hash?({ config, hashFile }): Promise<string>; // content hash for stale detection
}
```

Without `hash`, only changes to the dataset's configuration mark it as changed; changes to the data behind it are not detected. Sources run in the
browser too, so anything that needs a server or credentials beyond a provider key does not fit
the web app; such sources can still be CLI-only plugins.
