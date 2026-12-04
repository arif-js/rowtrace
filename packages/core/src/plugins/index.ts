import { Registry } from './registry.js';
import type { PluginRegistry } from './types.js';
import {
  exportStepType,
  fileSourceType,
  sourceStepType,
  sqlStepType,
  transformStepType,
} from '../steps/builtin.js';
import { llmStepType } from '../llm/step.js';
import { builtinProviders } from '../llm/providers.js';
import { builtinPolicies } from '../policy/builtin.js';

export { Registry } from './registry.js';
export * from './types.js';

/** A registry with every built in step type, provider, policy and source type registered. */
export function createDefaultRegistry(): PluginRegistry {
  const r = new Registry();
  r.registerSourceType(fileSourceType);
  for (const s of [sourceStepType, sqlStepType, transformStepType, llmStepType, exportStepType])
    r.registerStepType(s as never);
  for (const p of builtinProviders) r.registerProvider(p);
  for (const p of builtinPolicies) r.registerPolicy(p);
  return r;
}
