import type { StepSpec } from '@rowtrace/core';
import { Field } from '../../lib/ui';
import type { Patch } from './StepEditor';

export function ExportEditor({ step, patch }: { step: StepSpec; patch: Patch }) {
  return (
    <>
      <Field label="Format">
        <select
          className="input"
          value={String(step.format ?? 'csv')}
          onChange={(e) => patch((s) => ({ ...s, format: e.target.value }))}
        >
          <option value="csv">csv</option>
          <option value="parquet">parquet</option>
          <option value="json">json</option>
        </select>
      </Field>
      <Field
        label="File name"
        help="Written to exports/ in the project (and to --out with the CLI). Exports refuse draft LLM results."
      >
        <input
          className="input font-mono"
          value={String(step.path ?? '')}
          placeholder={`${step.inputs[0] ?? 'output'}.${String(step.format ?? 'csv')}`}
          onChange={(e) => patch((s) => ({ ...s, path: e.target.value || undefined }))}
        />
      </Field>
    </>
  );
}
