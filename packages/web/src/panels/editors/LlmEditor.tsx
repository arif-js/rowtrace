import { useEffect, useState } from 'react';
import {
  approvalStatus,
  estimateLlmStep,
  extractPlaceholders,
  modelsFor,
  findPrice,
  type LlmStep,
  type LlmStepEstimate,
  type StepSpec,
} from '@rowtrace/core';
import { useApp } from '../../app/store';
import { getApiKey, getSettings } from '../../app/keys';
import { LazyEditor } from '../../lib/LazyEditor';
import { useSchema } from '../../lib/hooks';
import { Badge, Field, Icon, formatCost, formatNumber } from '../../lib/ui';
import type { Patch } from './StepEditor';
import { SchemaBuilder } from './SchemaBuilder';
import { ApprovalBox } from './ApprovalBox';

export function LlmEditor({ step: raw, patch }: { step: StepSpec; patch: Patch }) {
  const step = raw as LlmStep;
  const { session, run, previewStep, dataVersion, pipeline } = useApp();
  const input = step.inputs[0];
  const schema = useSchema(input);
  const columns = schema?.map((c) => c.name) ?? [];
  const providers = session?.registry.providers() ?? [];
  const models = modelsFor(step.provider);
  const set = <K extends keyof LlmStep>(k: K, v: LlmStep[K] | undefined) =>
    patch((s) => {
      const next = { ...s } as Record<string, unknown>;
      if (v === undefined || v === '') delete next[k as string];
      else next[k as string] = v;
      return next as StepSpec;
    });
  const setParam = (k: string, v: number | undefined) =>
    patch((s) => {
      const params = { ...((s.params as Record<string, unknown>) ?? {}) };
      if (v === undefined || Number.isNaN(v)) delete params[k];
      else params[k] = v;
      return { ...s, params };
    });
  const unknown = extractPlaceholders(step.prompt ?? '').filter(
    (p) => schema && !columns.includes(p),
  );
  const status = session ? approvalStatus(step, session.registry) : null;

  const [estimate, setEstimate] = useState<LlmStepEstimate | null>(null);
  const valid = Boolean(pipeline?.steps.some((s) => s.id === step.id));
  useEffect(() => {
    let cancelled = false;
    setEstimate(null);
    if (!session || !input || !schema || !valid) return;
    const t = setTimeout(async () => {
      try {
        const e = await estimateLlmStep(step, session.engine, input, {
          cache: session.store.cache,
          limitRows: pipeline?.policies?.max_rows_per_llm_step as number | undefined,
        });
        if (!cancelled) setEstimate(e);
      } catch {
        /* estimates are best effort */
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, input, schema, valid, dataVersion, JSON.stringify(step)]);

  const sampleSize =
    step.sample_size ?? pipeline?.settings?.preview_sample_size ?? getSettings().sampleSize;
  const providerDef = session?.registry.getProvider(step.provider);
  const needsKey = providerDef?.requiresApiKey !== false && !getApiKey(step.provider);

  return (
    <div className="space-y-3">
      {status?.state === 'approved' ? (
        <ApprovalBox step={step} />
      ) : (
        <div className="flex items-center gap-2 rounded-[10px] border border-line bg-side px-3 py-2">
          <span className="text-[12px] text-slate-600">Approval</span>
          {status && <Badge kind="draft" />}
          <span className="flex-1 truncate text-[11px] text-slate-500">{status?.message}</span>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Provider">
          <select
            className="input"
            value={step.provider}
            onChange={(e) => set('provider', e.target.value)}
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            {!providers.some((p) => p.id === step.provider) && (
              <option value={step.provider}>{step.provider} (not registered)</option>
            )}
          </select>
        </Field>
        <Field label="Model">
          <input
            className="input font-mono"
            list={`models-${step.id}`}
            value={step.model}
            onChange={(e) => set('model', e.target.value)}
            data-testid="llm-model"
          />
          <datalist id={`models-${step.id}`}>
            {models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </Field>
      </div>
      {!findPrice(step.model, step.provider) && (
        <div className="text-[11px] text-amber-700">
          No price known for this model, so cost shows as unknown. Edit the price table in
          core/src/llm/models.ts.
        </div>
      )}
      {needsKey && (
        <div className="text-[11px] text-amber-700">
          No API key set for {providerDef?.label ?? step.provider}. Add one in Settings. Cached rows
          still work without a key.
        </div>
      )}
      <div className="grid grid-cols-3 gap-2">
        <Field label="max_tokens">
          <input
            type="number"
            className="input"
            value={step.params?.max_tokens ?? ''}
            onChange={(e) =>
              setParam('max_tokens', e.target.value === '' ? undefined : Number(e.target.value))
            }
          />
        </Field>
        <Field label="temperature">
          <input
            type="number"
            step="0.1"
            min={0}
            max={2}
            className="input"
            value={step.params?.temperature ?? ''}
            onChange={(e) =>
              setParam('temperature', e.target.value === '' ? undefined : Number(e.target.value))
            }
          />
        </Field>
        <Field label="top_p">
          <input
            type="number"
            step="0.05"
            min={0}
            max={1}
            className="input"
            value={step.params?.top_p ?? ''}
            onChange={(e) =>
              setParam('top_p', e.target.value === '' ? undefined : Number(e.target.value))
            }
          />
        </Field>
      </div>
      <Field label="System prompt (optional)">
        <textarea
          className="input text-[12px]"
          rows={2}
          value={step.system ?? ''}
          onChange={(e) => set('system', e.target.value)}
        />
      </Field>
      <div>
        <span className="label">Prompt (type {'{{'} for column placeholders)</span>
        <LazyEditor
          language="rowtrace-prompt"
          height={180}
          value={step.prompt ?? ''}
          placeholders={columns}
          onChange={(v) => set('prompt', v)}
          testId="prompt-editor"
        />
        {unknown.length > 0 && (
          <div className="mt-1 text-[11px] text-red-700">
            Unknown placeholder{unknown.length > 1 ? 's' : ''}: {unknown.join(', ')}
          </div>
        )}
        {columns.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {columns.map((c) => (
              <button
                key={c}
                className="rounded bg-slate-100 px-1 font-mono text-[11px] hover:bg-slate-200"
                onClick={() => set('prompt', `${step.prompt ?? ''}{{${c}}}`)}
              >
                {c}
              </button>
            ))}
          </div>
        )}
      </div>
      <SchemaBuilder value={step.output_schema} onChange={(v) => set('output_schema', v)} />
      {!step.output_schema && (
        <Field label="Output column" help="Plain text output goes into this column.">
          <input
            className="input font-mono"
            value={step.output_column ?? ''}
            placeholder="llm_output"
            onChange={(e) => set('output_column', e.target.value)}
          />
        </Field>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Row key" help="Stable id column; defaults to a hash of the row.">
          <select
            className="input"
            value={step.row_key ?? ''}
            onChange={(e) => set('row_key', e.target.value)}
          >
            <option value="">row hash</option>
            {columns.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="Preview sample">
          <input
            type="number"
            min={1}
            className="input"
            value={step.sample_size ?? ''}
            placeholder={String(sampleSize)}
            onChange={(e) =>
              set('sample_size', e.target.value === '' ? undefined : Number(e.target.value))
            }
          />
        </Field>
        <Field label="Batch size">
          <input
            type="number"
            min={1}
            className="input"
            value={step.batch_size ?? ''}
            placeholder="10"
            onChange={(e) =>
              set('batch_size', e.target.value === '' ? undefined : Number(e.target.value))
            }
          />
        </Field>
        <Field label="Concurrency">
          <input
            type="number"
            min={1}
            max={64}
            className="input"
            value={step.concurrency ?? ''}
            placeholder="4"
            onChange={(e) =>
              set('concurrency', e.target.value === '' ? undefined : Number(e.target.value))
            }
          />
        </Field>
      </div>
      <div className="rounded border border-slate-200 p-2 text-[12px]" data-testid="cost-estimate">
        <div className="panel-title mb-1">Estimate for a full run</div>
        {estimate ? (
          <div className="grid grid-cols-2 gap-x-3 text-slate-600">
            <span>Rows</span>
            <span className="text-right">{formatNumber(estimate.rowCount)}</span>
            <span>Rows to call (not cached)</span>
            <span className="text-right">{formatNumber(estimate.rowsToCall)}</span>
            <span>Tokens in / out per row</span>
            <span className="text-right">
              ~{estimate.avgInputTokens} / ≤{estimate.maxOutputTokens}
            </span>
            <span className="font-medium text-slate-800">Upper bound cost</span>
            <span className="text-right font-medium text-slate-800">
              {formatCost(estimate.estimatedCostUsd)}
            </span>
          </div>
        ) : (
          <div className="text-slate-500">
            {input ? 'Run the upstream step to estimate.' : 'Add an input dataset.'}
          </div>
        )}
      </div>
      <button
        className="btn w-full justify-center"
        disabled={run.running || !valid}
        onClick={() => void previewStep(step.id)}
        data-testid="preview-step"
      >
        <Icon name="eye" /> Preview on {sampleSize} rows
      </button>
      <p className="text-[11px] text-slate-500">
        Preview results stay in a preview table: they never flow downstream or into exports.
        Previewed rows are cached, so the full run after approval only calls new or changed rows.
      </p>
      {status?.state !== 'approved' && <ApprovalBox step={step} />}
    </div>
  );
}
