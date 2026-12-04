import type { StepSpec } from '@rowtrace/core';
import { useApp } from '../../app/store';
import { Badge, Field, Icon } from '../../lib/ui';
import { SqlEditor } from './SqlEditor';
import { TransformEditor } from './TransformEditor';
import { LlmEditor } from './LlmEditor';
import { ExportEditor } from './ExportEditor';
import { GenericEditor } from './GenericEditor';

export type Patch = (fn: (s: StepSpec) => StepSpec) => void;

export function StepEditor({ id }: { id: string }) {
  const { doc, plan, run, updateDoc, runStep, select, showData, issues } = useApp();
  const step = doc!.steps.find((s) => s.id === id)!;
  const planned = plan?.byId.get(id);
  const stepIssues = issues.filter((i) => i.stepId === id);
  const available = [
    ...Object.keys(doc!.datasets),
    ...(doc!.steps.filter((s) => s.id !== id && s.output).map((s) => s.output) as string[]),
  ];

  const patch: Patch = (fn) =>
    updateDoc((d) => ({ ...d, steps: d.steps.map((s) => (s.id === id ? fn(s) : s)) }));

  const rename = (next: string) => {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(next) || doc!.steps.some((s) => s.id === next)) return;
    updateDoc(
      (d) => ({ ...d, steps: d.steps.map((s) => (s.id === id ? { ...s, id: next } : s)) }),
      { select: next },
    );
  };

  const remove = () => {
    if (!confirm(`Delete step ${id}?`)) return;
    updateDoc((d) => ({ ...d, steps: d.steps.filter((s) => s.id !== id) }));
    select(null);
  };

  let body: React.ReactNode;
  switch (step.type) {
    case 'sql':
      body = <SqlEditor step={step} patch={patch} available={available} />;
      break;
    case 'transform':
      body = <TransformEditor step={step} patch={patch} />;
      break;
    case 'llm':
      body = <LlmEditor step={step} patch={patch} />;
      break;
    case 'export':
      body = <ExportEditor step={step} patch={patch} />;
      break;
    default:
      body = <GenericEditor step={step} patch={patch} />;
  }

  const runningState = run.status[id];
  return (
    <div className="space-y-3 p-4" data-testid="step-editor">
      <div className="flex items-center gap-2">
        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] uppercase text-slate-600">
          {step.type}
        </span>
        <input
          className="input flex-1 font-semibold"
          defaultValue={id}
          key={id}
          onBlur={(e) => rename(e.target.value.trim())}
          aria-label="Step id"
        />
        {runningState === 'running' ? (
          <Badge kind="running" />
        ) : (
          planned && <Badge kind={planned.status} />
        )}
      </div>
      {planned?.reasons.length ? (
        <ul className="list-disc pl-5 text-[12px] text-slate-500">
          {planned.reasons.map((r, n) => (
            <li key={n}>{r.message}</li>
          ))}
        </ul>
      ) : null}
      {run.errors[id] && (
        <div className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[12px] text-red-800">
          {run.errors[id]}
        </div>
      )}
      {stepIssues.length > 0 && (
        <ul className="space-y-1">
          {stepIssues.map((i, n) => (
            <li
              key={n}
              className={`rounded px-2 py-1 text-[12px] ${i.severity === 'error' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`}
            >
              {i.message}
            </li>
          ))}
        </ul>
      )}
      <Field label="Description">
        <input
          className="input"
          value={step.description ?? ''}
          placeholder="What this step does"
          onChange={(e) => patch((s) => ({ ...s, description: e.target.value || undefined }))}
        />
      </Field>
      <Field label="Inputs">
        <div className="flex flex-wrap gap-1">
          {step.inputs.map((inp) => (
            <span
              key={inp}
              className="flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[12px]"
            >
              {inp}
              <button
                aria-label={`remove ${inp}`}
                className="text-slate-400 hover:text-red-600"
                onClick={() => patch((s) => ({ ...s, inputs: s.inputs.filter((x) => x !== inp) }))}
              >
                ×
              </button>
            </span>
          ))}
          <select
            className="input w-auto py-0.5 text-[12px]"
            value=""
            onChange={(e) =>
              e.target.value && patch((s) => ({ ...s, inputs: [...s.inputs, e.target.value] }))
            }
          >
            <option value="">+ add input</option>
            {available
              .filter((a) => !step.inputs.includes(a))
              .map((a) => (
                <option key={a}>{a}</option>
              ))}
          </select>
        </div>
      </Field>
      {step.type !== 'export' && (
        <Field label="Output dataset">
          <input
            className="input font-mono"
            value={step.output ?? ''}
            onChange={(e) => patch((s) => ({ ...s, output: e.target.value || undefined }))}
          />
        </Field>
      )}
      {body}
      <div className="flex gap-2 border-t border-slate-100 pt-3">
        <button
          className="btn btn-primary"
          onClick={() => void runStep(id)}
          disabled={run.running}
          data-testid="run-step"
        >
          <Icon name="play" /> Run step
        </button>
        {step.output && (
          <button className="btn" onClick={() => showData(step.output!)}>
            <Icon name="eye" /> Data
          </button>
        )}
        <div className="flex-1" />
        <button className="btn btn-danger" onClick={remove}>
          <Icon name="trash" /> Delete
        </button>
      </div>
    </div>
  );
}
