import type { LlmProviderDefinition } from '../llm/types.js';
import type { PolicyDefinition } from '../policy/types.js';
import type { PluginRegistry, SourceTypeDefinition, StepTypeDefinition } from './types.js';
import { RowtraceError } from '../util/errors.js';

export class Registry implements PluginRegistry {
  private steps = new Map<string, StepTypeDefinition<any>>();
  private providerMap = new Map<string, LlmProviderDefinition>();
  private policyMap = new Map<string, PolicyDefinition<any>>();
  private sources = new Map<string, SourceTypeDefinition<any>>();

  registerStepType<C>(definition: StepTypeDefinition<C>): void {
    assertId(definition.type, 'step type');
    if (this.steps.has(definition.type))
      throw new RowtraceError(
        `step type ${definition.type} is already registered`,
        'plugin.duplicate',
      );
    this.steps.set(definition.type, definition as StepTypeDefinition<any>);
  }
  registerProvider(definition: LlmProviderDefinition): void {
    assertId(definition.id, 'provider');
    if (this.providerMap.has(definition.id))
      throw new RowtraceError(
        `provider ${definition.id} is already registered`,
        'plugin.duplicate',
      );
    this.providerMap.set(definition.id, definition);
  }
  registerPolicy<C>(definition: PolicyDefinition<C>): void {
    assertId(definition.id, 'policy');
    if (this.policyMap.has(definition.id))
      throw new RowtraceError(`policy ${definition.id} is already registered`, 'plugin.duplicate');
    this.policyMap.set(definition.id, definition as PolicyDefinition<any>);
  }
  registerSourceType<C>(definition: SourceTypeDefinition<C>): void {
    assertId(definition.source, 'source type');
    if (this.sources.has(definition.source))
      throw new RowtraceError(
        `source type ${definition.source} is already registered`,
        'plugin.duplicate',
      );
    this.sources.set(definition.source, definition as SourceTypeDefinition<any>);
  }
  getStepType(type: string) {
    return this.steps.get(type);
  }
  getProvider(id: string) {
    return this.providerMap.get(id);
  }
  getPolicy(id: string) {
    return this.policyMap.get(id);
  }
  getSourceType(source: string) {
    return this.sources.get(source);
  }
  stepTypes() {
    return [...this.steps.values()];
  }
  providers() {
    return [...this.providerMap.values()];
  }
  policies() {
    return [...this.policyMap.values()];
  }
  sourceTypes() {
    return [...this.sources.values()];
  }
}

function assertId(id: string, what: string) {
  if (!/^[a-z][a-z0-9_-]*$/.test(id)) {
    throw new RowtraceError(
      `${what} id "${id}" must be lowercase letters, digits, _ or -`,
      'plugin.invalid',
    );
  }
}
