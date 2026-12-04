import { llmStepSchema, piiKinds, type LlmStep, type Pipeline } from '../spec/schema.js';
import { maskPii } from '../policy/pii.js';
import type { ColumnInfo, Engine, Row } from '../engine/types.js';
import type {
  StepRunContext,
  StepTypeDefinition,
  StepResult,
  ValidationIssue,
} from '../plugins/types.js';
import type { CallRecord } from '../audit/types.js';
import type { LlmStepEstimate } from '../policy/types.js';
import { extractPlaceholders, renderTemplate } from '../spec/template.js';
import { computeSignature } from '../approval/index.js';
import { canonicalJson } from '../util/canonical.js';
import { sha256 } from '../util/sha256.js';
import { RowtraceError, errorMessage } from '../util/errors.js';
import { validateJsonSchema, extractJson } from './json-schema.js';
import { estimateTokens, priceFor } from './models.js';
import { mapWithConcurrency, withRetry } from './retry.js';
import type { LlmResponse } from './types.js';
import type { ColumnLineage } from '../lineage/types.js';

export const DEFAULT_BATCH_SIZE = 10;
export const DEFAULT_CONCURRENCY = 4;
export const DEFAULT_TEXT_COLUMN = 'llm_output';

/** Raised when a policy stops the whole run (for example the budget). */
export class RunAbortedError extends RowtraceError {
  constructor(
    message: string,
    readonly policy: string,
  ) {
    super(message, 'run.aborted', { policy });
  }
}

function jsonTypeToDuck(schema: Record<string, any> | undefined): string {
  const t = Array.isArray(schema?.type)
    ? schema!.type.find((x: string) => x !== 'null')
    : schema?.type;
  switch (t) {
    case 'string':
      return 'VARCHAR';
    case 'integer':
      return 'BIGINT';
    case 'number':
      return 'DOUBLE';
    case 'boolean':
      return 'BOOLEAN';
    default:
      return 'VARCHAR'; // objects and arrays are stored as JSON text
  }
}

/** Columns the LLM step adds to its input. */
export function llmOutputColumns(step: LlmStep): ColumnInfo[] {
  const cols: ColumnInfo[] = [];
  const schema = step.output_schema as Record<string, any> | undefined;
  if (schema && schema.type === 'object' && schema.properties) {
    for (const [name, prop] of Object.entries(schema.properties as Record<string, any>))
      cols.push({ name, type: jsonTypeToDuck(prop) });
  } else if (schema) {
    cols.push({ name: step.output_column ?? DEFAULT_TEXT_COLUMN, type: 'VARCHAR' });
  } else {
    cols.push({ name: step.output_column ?? DEFAULT_TEXT_COLUMN, type: 'VARCHAR' });
  }
  cols.push({ name: `${step.id}_status`, type: 'VARCHAR' });
  return cols;
}

/** Hash of the values a row contributes to the prompt. Unrelated column changes keep the cache warm. */
export function llmRowHash(step: LlmStep, row: Row): string {
  const used: Record<string, unknown> = {};
  for (const p of extractPlaceholders(step.prompt + '\n' + (step.system ?? '')))
    used[p] = row[p] ?? null;
  return sha256(canonicalJson(used));
}

export function cacheKey(rowHash: string, signature: string): string {
  return sha256(`${rowHash}|${signature}`);
}

export function rowKeyOf(step: LlmStep, row: Row, rowHash: string): string {
  if (step.row_key) {
    const v = row[step.row_key];
    if (v !== undefined && v !== null) return typeof v === 'bigint' ? v.toString() : String(v);
  }
  return rowHash.slice(0, 16);
}

function toCell(value: unknown, type: string): unknown {
  if (value === undefined || value === null) return null;
  if (type === 'VARCHAR' && typeof value !== 'string') return JSON.stringify(value);
  if (type === 'BIGINT' && typeof value === 'number') return Math.trunc(value);
  return value;
}

function outputCells(step: LlmStep, parsed: unknown, text: string | null): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const schema = step.output_schema as Record<string, any> | undefined;
  const cols = llmOutputColumns(step).slice(0, -1);
  if (schema && schema.type === 'object' && schema.properties) {
    const obj = (parsed ?? {}) as Record<string, unknown>;
    for (const c of cols) out[c.name] = toCell(obj[c.name], c.type);
  } else if (schema) {
    out[cols[0]!.name] = parsed === undefined ? null : JSON.stringify(parsed);
  } else {
    out[cols[0]!.name] = text;
  }
  return out;
}

interface RowOutcome {
  cells: Record<string, unknown>;
  status: CallRecord['status'];
  cost: number | null;
}

export async function estimateLlmStep(
  step: LlmStep,
  engine: Engine,
  inputTable: string,
  options: {
    sampleRows?: number;
    limitRows?: number;
    cache?: import('../audit/types.js').CallCache;
  } = {},
): Promise<LlmStepEstimate> {
  const total = await engine.rowCount(inputTable);
  const rowCount = options.limitRows !== undefined ? Math.min(total, options.limitRows) : total;
  const sample = await engine.readRows(inputTable, {
    limit: Math.min(rowCount, options.sampleRows ?? 50),
  });
  const avgChars = sample.length
    ? sample.reduce((s, r) => s + renderTemplate(step.prompt, r).length, 0) / sample.length
    : step.prompt.length;
  const avgInputTokens = Math.ceil(avgChars / 4) + (step.system ? estimateTokens(step.system) : 0);
  const maxOutputTokens = Number(step.params?.max_tokens ?? 1024);
  let rowsToCall = rowCount;
  if (options.cache && rowCount <= 200_000) {
    const signature = computeSignature(step);
    let cached = 0;
    for (let offset = 0; offset < rowCount; offset += 5000) {
      const rows = await engine.readRows(inputTable, {
        offset,
        limit: Math.min(5000, rowCount - offset),
      });
      for (const r of rows)
        if (await options.cache.get(cacheKey(llmRowHash(step, r), signature))) cached++;
    }
    rowsToCall = rowCount - cached;
  }
  const perRow = priceFor(
    step.model,
    { input_tokens: avgInputTokens, output_tokens: maxOutputTokens },
    step.provider,
  );
  return {
    step,
    rowCount,
    rowsToCall,
    avgInputTokens,
    maxOutputTokens,
    estimatedCostUsd: perRow === null ? null : perRow * rowsToCall,
  };
}

async function callOnce(ctx: StepRunContext, step: LlmStep, prompt: string): Promise<LlmResponse> {
  const provider = ctx.services.registry.getProvider(step.provider)!;
  const fetchImpl = ctx.services.fetch ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchImpl) throw new RowtraceError('no fetch implementation available', 'llm.fetch');
  return withRetry(
    () =>
      provider.complete(
        {
          model: step.model,
          prompt,
          ...(step.system ? { system: step.system } : {}),
          params: { ...(step.params ?? {}) },
          ...(step.output_schema ? { jsonSchema: step.output_schema } : {}),
          ...(ctx.signal ? { signal: ctx.signal } : {}),
        },
        {
          apiKey: ctx.services.getApiKey(step.provider),
          config: ctx.services.getProviderConfig(step.provider),
          fetch: fetchImpl,
        },
      ),
    {
      retries: 4,
      baseDelayMs: 500,
      maxDelayMs: 20_000,
      ...(ctx.signal ? { signal: ctx.signal } : {}),
      onRetry: (attempt, err, delay) =>
        ctx.emit({
          type: 'log',
          runId: ctx.runId,
          stepId: step.id,
          level: 'warn',
          message: `retry ${attempt} after ${Math.round(delay)}ms: ${errorMessage(err)}`,
        }),
    },
  );
}

async function processRow(
  ctx: StepRunContext,
  step: LlmStep,
  signature: string,
  row: Row,
): Promise<RowOutcome> {
  const services = ctx.services;
  const rowHash = llmRowHash(step, row);
  const rowKey = rowKeyOf(step, row, rowHash);
  const key = cacheKey(rowHash, signature);
  const startedAt = new Date().toISOString();
  const base = {
    run_id: ctx.runId,
    step_id: step.id,
    step_signature: signature,
    row_key: rowKey,
    row_hash: rowHash,
    provider: step.provider,
    model: step.model,
    params_json: canonicalJson(step.params ?? {}),
    mode: ctx.mode,
  } as const;

  const cached = await services.cache.get(key);
  if (cached) {
    const parsed = cached.parsed_json === null ? undefined : JSON.parse(cached.parsed_json);
    const prompt = renderTemplate(step.prompt, row);
    await services.recordCall({
      ...base,
      prompt_text: services.policies.maskOnly({
        step,
        provider: step.provider,
        model: step.model,
        prompt,
        row,
        spend: services.spend,
      }),
      pii_masked_count: 0,
      response_text: cached.response_text,
      parsed_json: cached.parsed_json,
      status: 'cached',
      error_message: null,
      input_tokens: 0,
      output_tokens: 0,
      cost_usd: 0,
      latency_ms: 0,
      started_at: startedAt,
    });
    return {
      cells: {
        ...outputCells(step, parsed, cached.response_text),
        [`${step.id}_status`]: 'cached',
      },
      status: 'cached',
      cost: 0,
    };
  }

  const rendered = renderTemplate(step.prompt, row);
  const check = services.policies.beforeCall({
    step,
    provider: step.provider,
    model: step.model,
    prompt: rendered,
    row,
    spend: services.spend,
  });
  if (check.blocked) {
    await services.recordCall({
      ...base,
      // The row was not sent. Its prompt is still logged for review, with any PII masked so
      // blocked rows never put personal data into the call log.
      prompt_text: maskPii(check.prompt, [...piiKinds]).text,
      pii_masked_count: check.maskedCount,
      response_text: null,
      parsed_json: null,
      status: 'policy_blocked',
      error_message: `${check.blocked.policy}: ${check.blocked.reason}`,
      input_tokens: 0,
      output_tokens: 0,
      cost_usd: 0,
      latency_ms: 0,
      started_at: startedAt,
    });
    if (check.blocked.scope === 'run')
      throw new RunAbortedError(check.blocked.reason, check.blocked.policy);
    if (check.blocked.scope === 'step')
      throw new RowtraceError(
        `${check.blocked.policy}: ${check.blocked.reason}`,
        'policy.block_step',
      );
    return {
      cells: { ...outputCells(step, undefined, null), [`${step.id}_status`]: 'policy_blocked' },
      status: 'policy_blocked',
      cost: 0,
    };
  }

  const provider = services.registry.getProvider(step.provider)!;
  if (provider.requiresApiKey && !services.getApiKey(step.provider)) {
    // Checked lazily: a fully cached step runs without a key.
    throw new RowtraceError(
      `no API key for ${provider.label}; add one in Settings (web) or set the environment variable (CLI)`,
      'llm.no_key',
    );
  }
  const prompt = check.prompt;
  let totalIn = 0;
  let totalOut = 0;
  let latency = 0;
  let lastText: string | null = null;
  let parsed: unknown;
  let status: CallRecord['status'] = 'ok';
  let error: string | null = null;
  const attempts = step.output_schema ? 2 : 1;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await callOnce(ctx, step, prompt);
      totalIn += res.usage.input_tokens;
      totalOut += res.usage.output_tokens;
      latency += res.latency_ms;
      lastText = res.text;
      if (!step.output_schema) {
        status = 'ok';
        error = null;
        break;
      }
      const value =
        res.json !== undefined ? { ok: true as const, value: res.json } : extractJson(res.text);
      if (!value.ok) {
        status = 'invalid_json';
        error = value.error;
        continue;
      }
      const problems = validateJsonSchema(value.value, step.output_schema as Record<string, any>);
      if (problems.length) {
        status = 'invalid_json';
        error = `schema mismatch: ${problems.slice(0, 5).join('; ')}`;
        continue;
      }
      parsed = value.value;
      status = 'ok';
      error = null;
      break;
    } catch (e) {
      if (ctx.signal?.aborted) throw e;
      status = 'error';
      error = errorMessage(e);
      break;
    }
  }
  const usage = { input_tokens: totalIn, output_tokens: totalOut };
  const cost =
    totalIn + totalOut === 0
      ? 0
      : provider.estimateCost
        ? provider.estimateCost(step.model, usage)
        : priceFor(step.model, usage, step.provider);
  if (cost === null) services.spend.unknown += 1;
  else services.spend.total += cost;
  services.policies.afterCall({
    step,
    provider: step.provider,
    model: step.model,
    prompt,
    row,
    spend: services.spend,
    costUsd: cost,
    responseText: lastText,
  });

  const parsedJson = parsed === undefined ? null : JSON.stringify(parsed);
  await services.recordCall({
    ...base,
    prompt_text: prompt,
    pii_masked_count: check.maskedCount,
    response_text: lastText,
    parsed_json: parsedJson,
    status,
    error_message: error,
    input_tokens: totalIn,
    output_tokens: totalOut,
    cost_usd: cost,
    latency_ms: latency,
    started_at: startedAt,
  });
  if (status === 'ok' && lastText !== null) {
    await services.cache.set(key, {
      response_text: lastText,
      parsed_json: parsedJson,
      input_tokens: totalIn,
      output_tokens: totalOut,
      cost_usd: cost,
      model: step.model,
      created_at: startedAt,
    });
  }
  return {
    cells: {
      ...outputCells(step, parsed, status === 'ok' ? lastText : null),
      [`${step.id}_status`]: status,
    },
    status,
    cost,
  };
}

export async function executeLlmStep(ctx: StepRunContext): Promise<StepResult> {
  const step = ctx.step as LlmStep;
  const services = ctx.services;
  const provider = services.registry.getProvider(step.provider);
  if (!provider) throw new RowtraceError(`unknown provider "${step.provider}"`, 'llm.provider');
  const input = step.inputs[0]!;
  const inputTable = ctx.inputTables[input]!;
  const inputSchema = await ctx.engine.getSchema(inputTable);
  const missing = extractPlaceholders(step.prompt + '\n' + (step.system ?? '')).filter(
    (p) => !inputSchema.some((c) => c.name === p),
  );
  if (missing.length) {
    throw new RowtraceError(
      `prompt uses unknown column(s): ${missing.join(', ')}; available: ${inputSchema.map((c) => c.name).join(', ')}`,
      'llm.placeholder',
    );
  }
  if (step.row_key && !inputSchema.some((c) => c.name === step.row_key)) {
    throw new RowtraceError(`row_key "${step.row_key}" is not a column of ${input}`, 'llm.row_key');
  }
  const signature = services.stepSignature ?? computeSignature(step);
  const added = llmOutputColumns(step);
  const collisions = added.filter((c) => inputSchema.some((i) => i.name === c.name));
  if (collisions.length) {
    throw new RowtraceError(
      `output column(s) ${collisions.map((c) => c.name).join(', ')} already exist in the input; rename them in output_schema or output_column`,
      'llm.collision',
    );
  }
  const columns = [...inputSchema, ...added];
  const total = await ctx.engine.rowCount(inputTable);
  const limit =
    ctx.mode === 'preview' ? Math.min(total, step.sample_size ?? services.sampleSize) : total;
  const batchSize = step.batch_size ?? DEFAULT_BATCH_SIZE;
  const concurrency = step.concurrency ?? DEFAULT_CONCURRENCY;

  const stats = { calls: 0, cached: 0, failed: 0, blocked: 0, invalid_json: 0, rows: 0 };
  let stepCost = 0;
  await ctx.engine.writeRows(ctx.outputTable!, columns, [], 'create');
  // Read and write in larger chunks; within a chunk rows go out in batches with a concurrency limit.
  const chunk = Math.max(batchSize, 200);
  for (let offset = 0; offset < limit; offset += chunk) {
    if (ctx.signal?.aborted) throw new RowtraceError('run cancelled', 'run.cancelled');
    const rows = await ctx.engine.readRows(inputTable, {
      offset,
      limit: Math.min(chunk, limit - offset),
    });
    const outRows: Row[] = [];
    for (let b = 0; b < rows.length; b += batchSize) {
      const batch = rows.slice(b, b + batchSize);
      const outcomes = await mapWithConcurrency(batch, concurrency, (row) =>
        processRow(ctx, step, signature, row),
      );
      outcomes.forEach((o, i) => {
        outRows.push({ ...batch[i]!, ...o.cells });
        stats.rows++;
        if (o.status === 'cached') stats.cached++;
        else if (o.status === 'ok') stats.calls++;
        else if (o.status === 'policy_blocked') stats.blocked++;
        else if (o.status === 'invalid_json') {
          stats.invalid_json++;
          stats.failed++;
          stats.calls++;
        } else {
          stats.failed++;
          stats.calls++;
        }
        if (o.cost) stepCost += o.cost;
      });
      ctx.emit({
        type: 'step_progress',
        runId: ctx.runId,
        stepId: step.id,
        rowsTotal: limit,
        rowsDone: stats.rows,
        rowsCached: stats.cached,
        failures: stats.failed + stats.blocked,
        costUsd: services.spend.total,
      });
    }
    await ctx.engine.writeRows(ctx.outputTable!, columns, outRows, 'append');
  }
  return {
    rowCount: stats.rows,
    stats: { ...stats, cost_usd: stepCost },
    warnings: stats.failed ? [`${stats.failed} row(s) failed; see the call log`] : [],
  };
}

export const llmStepType: StepTypeDefinition<ReturnType<typeof llmStepSchema.parse>> = {
  type: 'llm',
  label: 'LLM',
  icon: 'sparkles',
  description: 'Runs a prompt template over every row; the output becomes new columns.',
  schema: llmStepSchema,
  requiresOutput: true,
  minInputs: 1,
  maxInputs: 1,
  governed: true,
  validate(step, pipeline: Pipeline): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    if (step.output_schema) {
      const s = step.output_schema as Record<string, any>;
      if (s.type === 'object' && (!s.properties || Object.keys(s.properties).length === 0)) {
        issues.push({
          path: 'output_schema',
          stepId: step.id,
          severity: 'error',
          message: 'output_schema of type object needs properties',
        });
      }
    }
    if (step.approval && step.approval.signature !== computeSignature(step)) {
      issues.push({
        path: 'approval',
        stepId: step.id,
        severity: 'warning',
        message: 'step changed since it was approved; it is a draft until approved again',
      });
    }
    void pipeline;
    if (extractPlaceholders(step.prompt).length === 0) {
      issues.push({
        path: 'prompt',
        stepId: step.id,
        severity: 'warning',
        message: 'prompt has no {{column}} placeholders; every row gets the same prompt',
      });
    }
    return issues;
  },
  execute: executeLlmStep,
  async lineage({ step, inputSchemas, outputColumns }) {
    const s = step as LlmStep;
    const input = s.inputs[0]!;
    const inputCols = inputSchemas[input] ?? [];
    const placeholders = extractPlaceholders(s.prompt + '\n' + (s.system ?? ''));
    const signature = computeSignature(s);
    const added = new Set(llmOutputColumns(s).map((c) => c.name));
    const columns: Record<string, ColumnLineage> = {};
    for (const c of outputColumns) {
      if (added.has(c.name)) {
        columns[c.name] = {
          column: c.name,
          kind: 'llm',
          sources: placeholders
            .filter((p) => inputCols.some((ic) => ic.name === p))
            .map((p) => ({ dataset: input, column: p })),
          signature,
          detail: `${s.provider}/${s.model}`,
        };
      } else
        columns[c.name] = {
          column: c.name,
          kind: 'direct',
          sources: [{ dataset: input, column: c.name }],
        };
    }
    return { columns, partial: false };
  },
};
