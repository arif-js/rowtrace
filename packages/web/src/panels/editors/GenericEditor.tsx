import { useState } from 'react';
import type { StepSpec } from '@rowtrace/core';
import { useApp } from '../../app/store';
import { Field } from '../../lib/ui';
import type { Patch } from './StepEditor';

const BASE = new Set(['id', 'type', 'inputs', 'output', 'description', 'ui']);

/** Form for plugin step types, driven by the plugin's `fields` metadata (JSON fallback). */
export function GenericEditor({ step, patch }: { step: StepSpec; patch: Patch }) {
  const { session } = useApp();
  const def = session?.registry.getStepType(step.type);
  const config = Object.fromEntries(Object.entries(step).filter(([k]) => !BASE.has(k)));
  const [raw, setRaw] = useState(JSON.stringify(config, null, 2));
  const [err, setErr] = useState<string | null>(null);
  if (!def)
    return (
      <div className="text-[12px] text-red-700">
        Unknown step type &quot;{step.type}&quot;. Register it with a plugin.
      </div>
    );
  if (def.fields?.length) {
    return (
      <>
        {def.fields.map((f) => {
          const v = step[f.key];
          const set = (val: unknown) =>
            patch((s) => ({ ...s, [f.key]: val === '' ? undefined : val }));
          let input: React.ReactNode;
          switch (f.kind) {
            case 'number':
              input = (
                <input
                  type="number"
                  className="input"
                  value={v === undefined ? '' : String(v)}
                  onChange={(e) => set(e.target.value === '' ? '' : Number(e.target.value))}
                />
              );
              break;
            case 'boolean':
              input = (
                <input
                  type="checkbox"
                  checked={Boolean(v)}
                  onChange={(e) => set(e.target.checked)}
                />
              );
              break;
            case 'select':
              input = (
                <select
                  className="input"
                  value={String(v ?? '')}
                  onChange={(e) => set(e.target.value)}
                >
                  <option value="" />
                  {f.options?.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              );
              break;
            case 'textarea':
            case 'code':
              input = (
                <textarea
                  className="input font-mono text-[12px]"
                  rows={6}
                  value={String(v ?? '')}
                  onChange={(e) => set(e.target.value)}
                />
              );
              break;
            case 'string-list':
              input = (
                <input
                  className="input"
                  value={Array.isArray(v) ? v.join(', ') : ''}
                  onChange={(e) =>
                    set(
                      e.target.value
                        .split(',')
                        .map((x) => x.trim())
                        .filter(Boolean),
                    )
                  }
                />
              );
              break;
            case 'json':
              input = (
                <textarea
                  className="input font-mono text-[12px]"
                  rows={4}
                  defaultValue={JSON.stringify(v ?? null, null, 2)}
                  onBlur={(e) => {
                    try {
                      set(JSON.parse(e.target.value));
                    } catch {
                      /* keep */
                    }
                  }}
                />
              );
              break;
            default:
              input = (
                <input
                  className="input"
                  value={String(v ?? '')}
                  onChange={(e) => set(e.target.value)}
                />
              );
          }
          return (
            <Field key={f.key} label={f.label + (f.required ? ' *' : '')} help={f.help}>
              {input}
            </Field>
          );
        })}
      </>
    );
  }
  return (
    <Field label="Configuration (JSON)" help={def.description}>
      <textarea
        className="input font-mono text-[12px]"
        rows={10}
        value={raw}
        onChange={(e) => {
          setRaw(e.target.value);
          try {
            const parsed = JSON.parse(e.target.value) as Record<string, unknown>;
            setErr(null);
            patch((s) => {
              const kept = Object.fromEntries(Object.entries(s).filter(([k]) => BASE.has(k)));
              return { ...(kept as StepSpec), ...parsed };
            });
          } catch (x) {
            setErr(String(x));
          }
        }}
      />
      {err && <div className="text-[11px] text-red-700">{err}</div>}
    </Field>
  );
}
