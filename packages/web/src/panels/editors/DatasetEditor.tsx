import { useApp } from '../../app/store';
import { useSchema } from '../../lib/hooks';
import { Badge, Field, Icon, KindTile } from '../../lib/ui';

export function DatasetEditor({ name }: { name: string }) {
  const { doc, plan, updateDoc, runStep, showData, select, dataFiles } = useApp();
  const ds = doc!.datasets[name]!;
  const schema = useSchema(name);
  const planned = plan?.byId.get(`@${name}`);
  const used = doc!.steps.filter((s) => s.inputs.includes(name)).map((s) => s.id);
  const file = dataFiles.find((f) => f.path === ds.path);
  return (
    <div className="space-y-4 px-5 py-4">
      <div className="-mx-5 -mt-4 mb-1 flex items-center gap-2 border-b border-line-soft px-5 py-3.5">
        <KindTile type="source" size="md" />
        <span className="text-[11px] text-muted">Dataset</span>
        <div className="flex-1 truncate px-2 font-mono text-[15px] font-medium">{name}</div>
        {planned && <Badge kind={planned.status} />}
      </div>
      {planned?.reasons.length ? (
        <div className="text-[12px] text-slate-500">
          {planned.reasons.map((r) => r.message).join('; ')}
        </div>
      ) : null}
      <Field label="File">
        <div className="font-mono text-[12px]">{ds.path}</div>
        {!file && (
          <div className="text-[12px] text-red-700">
            This file is not in the project. Import it from the sidebar.
          </div>
        )}
      </Field>
      <Field label="Format">
        <select
          className="input"
          value={ds.format ?? ''}
          onChange={(e) =>
            updateDoc((d) => ({
              ...d,
              datasets: {
                ...d.datasets,
                [name]: { ...ds, format: (e.target.value || undefined) as 'csv' },
              },
            }))
          }
        >
          <option value="">detect from extension</option>
          <option value="csv">csv</option>
          <option value="parquet">parquet</option>
          <option value="json">json</option>
        </select>
      </Field>
      <div className="flex gap-2">
        <button className="btn" onClick={() => void runStep(`@${name}`)}>
          <Icon name="play" /> Load
        </button>
        <button className="btn" onClick={() => showData(name)}>
          <Icon name="eye" /> Preview
        </button>
        <div className="flex-1" />
        <button
          className="btn btn-danger"
          disabled={used.length > 0}
          title={
            used.length
              ? `Used by ${used.join(', ')}`
              : 'Remove dataset (the file stays in the project)'
          }
          onClick={() => {
            updateDoc((d) => {
              const { [name]: _drop, ...rest } = d.datasets;
              return { ...d, datasets: rest };
            });
            select(null);
          }}
        >
          <Icon name="trash" /> Remove
        </button>
      </div>
      {schema && (
        <div>
          <div className="panel-title mb-1">Schema</div>
          <table className="w-full overflow-hidden rounded-lg text-[12px]">
            <tbody>
              {schema.map((c) => (
                <tr key={c.name} className="border-b border-slate-100">
                  <td className="py-0.5 font-mono">{c.name}</td>
                  <td className="py-0.5 text-right text-slate-500">{c.type}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
