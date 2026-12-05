import { useApp } from '../app/store';
import { DatasetEditor } from './editors/DatasetEditor';
import { StepEditor } from './editors/StepEditor';

export function RightPanel() {
  const { selected, doc } = useApp();
  let body: React.ReactNode;
  if (!doc) body = null;
  else if (selected?.startsWith('@') && doc.datasets[selected.slice(1)])
    body = <DatasetEditor name={selected.slice(1)} />;
  else if (selected && doc.steps.some((s) => s.id === selected))
    body = <StepEditor key={selected} id={selected} />;
  else body = <Overview />;
  return (
    <aside
      className="flex w-[380px] shrink-0 flex-col overflow-y-auto border-l border-line bg-white"
      aria-label="Inspector"
    >
      {body}
    </aside>
  );
}

function Overview() {
  const { issues, select } = useApp();
  return (
    <div className="space-y-5 px-5 py-4">
      <div>
        <div className="panel-title mb-1">Pipeline</div>
        <p className="text-slate-600">
          Select a dataset or step on the canvas to edit it. Drag from a node&apos;s right handle to
          add a step that reads its output.
        </p>
      </div>
      {issues.length > 0 && (
        <div>
          <div className="panel-title mb-1">Problems</div>
          <ul className="space-y-1" data-testid="issues">
            {issues.map((i, n) => (
              <li
                key={n}
                className={`rounded border px-2 py-1 ${i.severity === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}
              >
                {i.stepId ? (
                  <button className="font-semibold underline" onClick={() => select(i.stepId!)}>
                    {i.stepId}
                  </button>
                ) : (
                  <span className="font-mono text-[11px]">{i.path}</span>
                )}
                : {i.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <div className="panel-title mb-1">Keyboard</div>
        <ul className="space-y-1 text-slate-600">
          <li>
            <span className="kbd">Ctrl/Cmd + Enter</span> run selected step
          </li>
          <li>
            <span className="kbd">Ctrl/Cmd + Shift + Enter</span> run all stale steps
          </li>
          <li>
            <span className="kbd">Ctrl/Cmd + S</span> save pipeline.yaml
          </li>
        </ul>
      </div>
    </div>
  );
}
