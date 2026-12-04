import { useApp } from '../../app/store';
import { LazyEditor } from '../../lib/LazyEditor';

export function YamlTab() {
  const { yamlText, setYamlText, issues } = useApp();
  const errors = issues.filter((i) => i.severity === 'error');
  return (
    <div className="flex h-full">
      <div className="min-w-0 flex-1">
        <LazyEditor
          language="yaml"
          height="100%"
          value={yamlText}
          onChange={setYamlText}
          testId="yaml-editor"
        />
      </div>
      {errors.length > 0 && (
        <ul className="w-72 shrink-0 space-y-1 overflow-auto border-l border-slate-200 p-2 text-[12px]">
          {errors.map((e, i) => (
            <li key={i} className="rounded bg-red-50 px-2 py-1 text-red-800">
              <span className="font-mono text-[11px]">{e.stepId ?? e.path}</span>: {e.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
