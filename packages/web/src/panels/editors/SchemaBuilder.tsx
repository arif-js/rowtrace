import { useState } from 'react';
import { Icon } from '../../lib/ui';

type Prop = { name: string; type: string; enum: string; description: string; required: boolean };
const TYPES = ['string', 'number', 'integer', 'boolean', 'array', 'object'];

function toProps(schema: Record<string, unknown> | undefined): Prop[] {
  const props = (schema?.properties ?? {}) as Record<string, Record<string, unknown>>;
  const req = new Set((schema?.required as string[] | undefined) ?? []);
  return Object.entries(props).map(([name, p]) => ({
    name,
    type: String(p.type ?? 'string'),
    enum: Array.isArray(p.enum) ? p.enum.join(', ') : '',
    description: String(p.description ?? ''),
    required: req.has(name),
  }));
}

function fromProps(props: Prop[], previous?: Record<string, unknown>): Record<string, unknown> {
  const oldProps = (previous?.properties ?? {}) as Record<string, Record<string, unknown>>;
  const properties: Record<string, unknown> = {};
  for (const p of props) {
    if (!p.name) continue;
    const base = { ...(oldProps[p.name] ?? {}) };
    delete base.enum;
    delete base.description;
    const out: Record<string, unknown> = { ...base, type: p.type };
    if (p.enum.trim()) {
      const values = p.enum
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      out.enum = p.type === 'number' || p.type === 'integer' ? values.map(Number) : values;
    }
    if (p.description) out.description = p.description;
    properties[p.name] = out;
  }
  const required = props.filter((p) => p.required && p.name).map((p) => p.name);
  return { type: 'object', properties, ...(required.length ? { required } : {}) };
}

/** Output schema editor: a field builder plus a raw JSON mode. */
export function SchemaBuilder({
  value,
  onChange,
}: {
  value: Record<string, unknown> | undefined;
  onChange: (v: Record<string, unknown> | undefined) => void;
}) {
  const [mode, setMode] = useState<'builder' | 'json'>('builder');
  const [raw, setRaw] = useState(() => JSON.stringify(value ?? {}, null, 2));
  const [err, setErr] = useState<string | null>(null);
  const props = toProps(value);
  const update = (next: Prop[]) => onChange(next.length ? fromProps(next, value) : undefined);

  return (
    <div className="rounded border border-slate-200 p-2" data-testid="schema-builder">
      <div className="mb-1 flex items-center gap-2">
        <span className="label mb-0 flex-1">Structured output (JSON schema)</span>
        <button
          className={`tab ${mode === 'builder' ? 'tab-active' : ''}`}
          onClick={() => setMode('builder')}
        >
          Fields
        </button>
        <button
          className={`tab ${mode === 'json' ? 'tab-active' : ''}`}
          onClick={() => {
            setRaw(JSON.stringify(value ?? {}, null, 2));
            setErr(null);
            setMode('json');
          }}
        >
          JSON
        </button>
      </div>
      {mode === 'builder' ? (
        <div className="space-y-1">
          {props.length === 0 && (
            <div className="text-[11px] text-slate-500">
              No fields: the model returns plain text. Add fields to get one column per field.
            </div>
          )}
          {props.map((p, i) => (
            <div key={i} className="grid grid-cols-[1fr_88px_auto_auto] items-center gap-1">
              <input
                className="input py-0.5 font-mono text-[12px]"
                value={p.name}
                placeholder="field"
                onChange={(e) =>
                  update(
                    props.map((x, n) =>
                      n === i ? { ...x, name: e.target.value.replace(/[^A-Za-z0-9_]/g, '_') } : x,
                    ),
                  )
                }
              />
              <select
                className="input py-0.5 text-[12px]"
                value={p.type}
                onChange={(e) =>
                  update(props.map((x, n) => (n === i ? { ...x, type: e.target.value } : x)))
                }
              >
                {TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <label
                className="flex items-center gap-1 text-[11px] text-slate-500"
                title="required"
              >
                <input
                  type="checkbox"
                  checked={p.required}
                  onChange={(e) =>
                    update(
                      props.map((x, n) => (n === i ? { ...x, required: e.target.checked } : x)),
                    )
                  }
                />
                req
              </label>
              <button
                className="px-1 text-slate-400 hover:text-red-600"
                aria-label="remove field"
                onClick={() => update(props.filter((_, n) => n !== i))}
              >
                <Icon name="trash" />
              </button>
              <input
                className="input col-span-4 py-0.5 text-[11px]"
                value={p.enum}
                placeholder="allowed values, comma separated (optional)"
                onChange={(e) =>
                  update(props.map((x, n) => (n === i ? { ...x, enum: e.target.value } : x)))
                }
              />
            </div>
          ))}
          <button
            className="btn py-0.5 text-[12px]"
            onClick={() =>
              update([
                ...props,
                {
                  name: `field_${props.length + 1}`,
                  type: 'string',
                  enum: '',
                  description: '',
                  required: true,
                },
              ])
            }
            data-testid="add-field"
          >
            + field
          </button>
        </div>
      ) : (
        <>
          <textarea
            className="input font-mono text-[12px]"
            rows={8}
            value={raw}
            onChange={(e) => {
              setRaw(e.target.value);
              try {
                const parsed = JSON.parse(e.target.value) as Record<string, unknown>;
                setErr(null);
                onChange(Object.keys(parsed).length ? parsed : undefined);
              } catch (x) {
                setErr(String(x));
              }
            }}
          />
          {err && <div className="text-[11px] text-red-700">{err}</div>}
        </>
      )}
    </div>
  );
}
