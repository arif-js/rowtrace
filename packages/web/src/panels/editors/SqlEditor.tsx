import type { StepSpec } from '@rowtrace/core';
import { LazyEditor } from '../../lib/LazyEditor';
import { useSchemas } from '../../lib/hooks';
import type { Patch } from './StepEditor';

export function SqlEditor({
  step,
  patch,
  available,
}: {
  step: StepSpec;
  patch: Patch;
  available: string[];
}) {
  const schemas = useSchemas(step.inputs);
  const words = [
    ...available,
    ...Object.values(schemas).flatMap((cols) => cols.map((c) => c.name)),
  ];
  return (
    <div>
      <span className="label">SQL (SELECT or WITH only; reference inputs by dataset name)</span>
      <LazyEditor
        language="sql"
        height={220}
        value={String(step.sql ?? '')}
        sqlWords={[...new Set(words)]}
        onChange={(sql) => patch((s) => ({ ...s, sql }))}
        testId="sql-editor"
      />
      {Object.keys(schemas).length > 0 && (
        <div className="mt-2 space-y-1 text-[11px] text-slate-500">
          {Object.entries(schemas).map(([name, cols]) => (
            <div key={name}>
              <span className="font-mono font-semibold text-slate-700">{name}</span>:{' '}
              {cols.map((c) => c.name).join(', ')}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
