import type { StepSpec } from '@rowtrace/core';
import { useApp } from '../../app/store';
import { Badge, Field, Icon, KINDS, KindTile } from '../../lib/ui';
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
    <div className="flex min-h-full flex-col" data-testid="step-editor">
      <div className="flex items-center gap-2 border-b border-line-soft px-5 py-3.5">
        <KindTile type={step.type} size="md" />
        <span className="text-[11px] text-muted">{KINDS[step.type]?.label ?? step.type}</span>
        <input
          className="h-8 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 font-mono text-[15px] font-medium hover:border-line focus:border-cobalt focus:outline-none"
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
      <div className="flex-1 space-y-4 px-5 py-4">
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
          <div className="flex flex-wrap items-center gap-1.5">
            {step.inputs.map((inp) => (
              <span
                key={inp}
                className="flex h-[26px] items-center gap-1 rounded-[7px] bg-paper pl-2 pr-1 font-mono text-[12px]"
              >
                {inp}
                <button
                  aria-label={`remove ${inp}`}
                  title="Remove input"
                  className="h-5 w-5 rounded-[5px] text-[14px] leading-none text-muted hover:text-bad"
                  onClick={() =>
                    patch((s) => ({ ...s, inputs: s.inputs.filter((x) => x !== inp) }))
                  }
                >
                  ×
                </button>
              </span>
            ))}
            <select
              className="input h-[26px] w-auto rounded-[7px] px-1.5 text-[12px]"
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
      </div>
      <div className="sticky bottom-0 flex gap-2 border-t border-line-soft bg-white px-5 py-3">
        <button
          className="btn btn-primary h-9 flex-1 justify-center"
          onClick={() => void runStep(id)}
          disabled={run.running}
          title="Run step (Ctrl/Cmd+Enter)"
          data-testid="run-step"
        >
          <Icon name="play" className="h-3 w-3" /> Run step
          <span className="font-mono text-[10px] opacity-75">⌘↵</span>
        </button>
        {step.output && (
          <button
            className="btn h-9"
            onClick={() => showData(step.output!)}
            title="Show output data"
          >
            <Icon name="eye" /> Data
          </button>
        )}
        <button
          className="btn btn-danger btn-icon h-9 w-9"
          onClick={remove}
          title="Delete step"
          aria-label="Delete step"
        >
          <Icon name="trash" />
        </button>
      </div>
    </div>
  );
}
