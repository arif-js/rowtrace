import {
  Document,
  isMap,
  isPair,
  isScalar,
  isSeq,
  parse as parseYaml,
  visit,
  YAMLMap,
  YAMLSeq,
  type Node,
} from 'yaml';
import { RowtraceError } from '../util/errors.js';
import type { Pipeline } from './schema.js';
import { validatePipeline, assertValid } from './validate.js';
import type { PluginRegistry } from '../plugins/types.js';

/** Parse YAML text into a plain object (no validation). */
export function parseYamlDocument(text: string): unknown {
  try {
    return parseYaml(text, { prettyErrors: true });
  } catch (e) {
    throw new RowtraceError(
      `pipeline.yaml is not valid YAML: ${(e as Error).message}`,
      'spec.yaml',
    );
  }
}

/** Parse and validate pipeline YAML. Throws a RowtraceError listing every problem. */
export function parsePipeline(text: string, registry: PluginRegistry): Pipeline {
  return assertValid(validatePipeline(parseYamlDocument(text), registry));
}

const TOP_ORDER = ['version', 'name', 'description', 'datasets', 'steps', 'policies', 'settings'];
const DATASET_ORDER = ['source', 'path', 'format', 'options', 'description'];
const STEP_ORDER = [
  'id',
  'type',
  'description',
  'inputs',
  'output',
  // sql / transform / export
  'sql',
  'ops',
  'format',
  'path',
  // llm
  'row_key',
  'provider',
  'model',
  'params',
  'system',
  'prompt',
  'output_schema',
  'output_column',
  'batch_size',
  'concurrency',
  'sample_size',
  'approval',
];
const APPROVAL_ORDER = ['status', 'by', 'at', 'note', 'signature'];
const POLICY_ORDER = ['models_allowed', 'pii', 'budget_usd_per_run', 'max_rows_per_llm_step'];
const SCHEMA_ORDER = [
  'type',
  'description',
  'enum',
  'minimum',
  'maximum',
  'items',
  'properties',
  'required',
];

function ordered(
  obj: Record<string, unknown>,
  order: string[],
  uiLast = false,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of order) if (obj[k] !== undefined) out[k] = obj[k];
  const rest = Object.keys(obj)
    .filter((k) => !order.includes(k) && obj[k] !== undefined && !(uiLast && k === 'ui'))
    .sort();
  for (const k of rest) out[k] = obj[k];
  if (uiLast && obj.ui !== undefined) out.ui = obj.ui;
  return out;
}

function orderSchema(schema: unknown): unknown {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema;
  const o = ordered(schema as Record<string, unknown>, SCHEMA_ORDER);
  if (o.properties && typeof o.properties === 'object') {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o.properties as Record<string, unknown>))
      props[k] = orderSchema(v);
    o.properties = props;
  }
  if (o.items) o.items = orderSchema(o.items);
  return o;
}

function normalizeForOutput(p: Pipeline): Record<string, unknown> {
  const datasets: Record<string, unknown> = {};
  for (const [name, ds] of Object.entries(p.datasets ?? {}))
    datasets[name] = ordered(ds as Record<string, unknown>, DATASET_ORDER);
  const steps = p.steps.map((s) => {
    const o = ordered(s as Record<string, unknown>, STEP_ORDER, true);
    if (Array.isArray(o.inputs) && o.inputs.length === 0 && o.type !== 'source') delete o.inputs;
    if (o.approval) o.approval = ordered(o.approval as Record<string, unknown>, APPROVAL_ORDER);
    if (o.output_schema) o.output_schema = orderSchema(o.output_schema);
    return o;
  });
  const policies =
    p.policies && Object.keys(p.policies).length ? ordered(p.policies, POLICY_ORDER) : undefined;
  return ordered(
    {
      ...p,
      datasets: Object.keys(datasets).length ? datasets : undefined,
      steps,
      policies,
      settings: p.settings && Object.keys(p.settings).length ? p.settings : undefined,
    },
    TOP_ORDER,
  );
}

function isSimpleCollection(node: Node): boolean {
  if (isSeq(node))
    return (
      node.items.length <= 8 &&
      node.items.every(
        (i) =>
          isScalar(i) &&
          String((i as { value: unknown }).value ?? '').length < 40 &&
          !String((i as { value: unknown }).value ?? '').includes('\n'),
      )
    );
  if (isMap(node)) {
    return (
      node.items.length > 0 &&
      node.items.length <= 4 &&
      node.items.every((pair) => {
        const v = pair.value as Node | null;
        if (isScalar(v))
          return String(v.value ?? '').length < 40 && !String(v.value ?? '').includes('\n');
        return v !== null && isSeq(v) && isSimpleCollection(v);
      })
    );
  }
  return false;
}

/**
 * Serialize a pipeline to YAML with a stable key order, block literals for multi-line strings
 * (SQL, prompts) and flow style for short lists and small maps. The output is diff friendly.
 */
export function serializePipeline(pipeline: Pipeline): string {
  const doc = new Document(normalizeForOutput(pipeline));
  visit(doc, {
    Pair(_key, pair, path) {
      const keyName = isScalar(pair.key) ? String(pair.key.value) : '';
      const v = pair.value as Node | null;
      if (!v) return;
      // Never collapse top level sections, steps or schema properties.
      const depth = path.filter((p) => isMap(p) || isSeq(p)).length;
      if (depth <= 1) return;
      const underDatasets = path.some(
        (p) => isPair(p) && isScalar(p.key) && p.key.value === 'datasets',
      );
      if (underDatasets) return;
      if (
        (isMap(v) || isSeq(v)) &&
        !['properties', 'output_schema', 'datasets', 'policies', 'approval', 'options'].includes(
          keyName,
        ) &&
        isSimpleCollection(v)
      ) {
        (v as YAMLMap | YAMLSeq).flow = true;
      }
    },
    Scalar(_key, node) {
      if (typeof node.value === 'string' && node.value.includes('\n')) node.type = 'BLOCK_LITERAL';
    },
  });
  return doc.toString({ lineWidth: 0, blockQuote: 'literal' });
}
