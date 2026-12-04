import type { z } from 'zod';
import type { Engine, ColumnInfo, Row } from '../engine/types.js';
import type { Pipeline, StepSpec, FileFormat } from '../spec/schema.js';
import type { ColumnLineage } from '../lineage/types.js';
import type { LlmProviderDefinition } from '../llm/types.js';
import type { PolicyDefinition } from '../policy/types.js';
import type { RunEvent, RunMode } from '../engine/events.js';
import type { CallCache, CallRecord } from '../audit/types.js';
import type { PolicySet } from '../policy/runner.js';

export interface ValidationIssue {
  path: string;
  message: string;
  stepId?: string;
  severity: 'error' | 'warning';
}

/** Describes a form field so the web app can render a generic config form for plugin steps. */
export interface FormField {
  key: string;
  label: string;
  kind: 'text' | 'textarea' | 'code' | 'number' | 'boolean' | 'select' | 'json' | 'string-list';
  options?: string[];
  help?: string;
  required?: boolean;
  language?: 'sql' | 'markdown' | 'json';
}

export interface StepRunContext {
  pipeline: Pipeline;
  step: StepSpec;
  engine: Engine;
  /** dataset name -> physical table name for each input */
  inputTables: Record<string, string>;
  /** physical table to write (undefined for steps without an output) */
  outputTable?: string;
  mode: RunMode;
  runId: string;
  signal?: AbortSignal;
  emit(event: RunEvent): void;
  /** Resolve a file path referenced by a source step to something the engine can read. */
  resolveFile(path: string): Promise<import('../engine/types.js').FileRef>;
  /** Hand an exported file to the platform (download in the web, write to disk in the CLI). */
  writeArtifact(name: string, bytes: Uint8Array, format: FileFormat): Promise<string>;
  services: StepServices;
}

/** Services used by LLM-style steps. Plugins may use them too. */
export interface StepServices {
  registry: PluginRegistry;
  policies: PolicySet;
  cache: CallCache;
  recordCall(record: CallRecord): Promise<void>;
  getApiKey(provider: string): string | undefined;
  getProviderConfig(provider: string): Record<string, unknown>;
  fetch?: import('../util/fetch.js').RtFetch;
  sampleSize: number;
  stepSignature?: string;
  /** Shared spend tracker across the run (USD). */
  spend: { total: number; unknown: number };
}

export interface StepResult {
  rowCount?: number;
  /** Extra numbers shown in run summaries (e.g. llm calls, cache hits). */
  stats?: Record<string, number>;
  artifacts?: string[];
  warnings?: string[];
}

export interface LineageContext {
  pipeline: Pipeline;
  step: StepSpec;
  /** dataset name -> columns */
  inputSchemas: Record<string, ColumnInfo[]>;
  outputColumns: ColumnInfo[];
  engine: Engine;
}

export interface StepLineage {
  columns: Record<string, ColumnLineage>;
  partial: boolean;
  notes?: string[];
}

export interface StepTypeDefinition<C = Record<string, unknown>> {
  type: string;
  label: string;
  /** Icon name hint for UIs (lucide-style names). */
  icon?: string;
  description?: string;
  /** zod schema for the type-specific fields (everything except id, type, inputs, output, description, ui). */
  schema: z.ZodType<C, z.ZodTypeDef, unknown>;
  requiresOutput: boolean;
  minInputs?: number;
  maxInputs?: number;
  fields?: FormField[];
  /** If true the step is governed: approvals and policies apply (LLM-like steps). */
  governed?: boolean;
  /** Fields hashed into the approval signature. Only for governed steps. */
  governingFields?: string[];
  /** Extra static checks against the whole pipeline. */
  validate?(step: StepSpec & C, pipeline: Pipeline): ValidationIssue[];
  /** For SQL-backed steps: the SELECT that produces the output (inputs referenced by dataset name). */
  compileSql?(step: StepSpec & C): string;
  execute(ctx: StepRunContext): Promise<StepResult>;
  lineage?(ctx: LineageContext): Promise<StepLineage>;
}

export interface SourceTypeDefinition<C = Record<string, unknown>> {
  source: string;
  label: string;
  schema: z.ZodType<C, z.ZodTypeDef, unknown>;
  /** Load the dataset into `table`. */
  load(ctx: {
    engine: Engine;
    table: string;
    config: C;
    resolveFile: StepRunContext['resolveFile'];
  }): Promise<void>;
  /** Content hash of the source data, used for stale detection. */
  hash?(ctx: { config: C; hashFile: (path: string) => Promise<string> }): Promise<string>;
}

export interface PluginRegistry {
  registerStepType<C>(definition: StepTypeDefinition<C>): void;
  registerProvider(definition: LlmProviderDefinition): void;
  registerPolicy<C>(definition: PolicyDefinition<C>): void;
  registerSourceType<C>(definition: SourceTypeDefinition<C>): void;
  getStepType(type: string): StepTypeDefinition<any> | undefined;
  getProvider(id: string): LlmProviderDefinition | undefined;
  getPolicy(id: string): PolicyDefinition<any> | undefined;
  getSourceType(source: string): SourceTypeDefinition<any> | undefined;
  stepTypes(): StepTypeDefinition<any>[];
  providers(): LlmProviderDefinition[];
  policies(): PolicyDefinition<any>[];
  sourceTypes(): SourceTypeDefinition<any>[];
}

export type { Row };
