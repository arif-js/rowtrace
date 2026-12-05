import { useEffect, useState } from 'react';
import { useApp } from '../app/store';
import {
  clearKeys,
  getAllKeys,
  getKeyMode,
  getProviderConfig,
  getSettings,
  setApiKey,
  setKeyMode,
  setProviderConfig,
  setSettings,
  type KeyMode,
} from '../app/keys';
import { Field } from '../lib/ui';

export default function SettingsDialog() {
  const { session, setSettingsOpen, capabilities, fsKind } = useApp();
  const providers = session?.registry.providers() ?? [];
  const [mode, setMode] = useState<KeyMode>(getKeyMode());
  const [keys, setKeys] = useState<Record<string, string>>(getAllKeys());
  const [configs, setConfigs] = useState<Record<string, Record<string, unknown>>>(() =>
    Object.fromEntries(providers.map((p) => [p.id, getProviderConfig(p.id)])),
  );
  const [settings, setLocal] = useState(getSettings());
  const [reveal, setReveal] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setSettingsOpen]);

  const save = () => {
    setKeyMode(mode);
    for (const p of providers) {
      setApiKey(p.id, keys[p.id] ?? '');
      setProviderConfig(
        p.id,
        Object.fromEntries(
          Object.entries(configs[p.id] ?? {}).filter(([, v]) => v !== '' && v !== undefined),
        ),
      );
    }
    setSettings(settings);
    setSettingsOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40"
      onMouseDown={(e) => e.target === e.currentTarget && setSettingsOpen(false)}
    >
      <div
        className="max-h-[90vh] w-[560px] overflow-y-auto rounded-lg bg-white p-5 shadow-xl"
        role="dialog"
        aria-label="Settings"
        aria-modal="true"
        data-testid="settings-dialog"
      >
        <h2 className="mb-1 text-base font-semibold">Settings</h2>
        <div className="mb-4 rounded border border-emerald-200 bg-emerald-50 p-2 text-[12px] text-emerald-900">
          Your API keys stay in this browser. They are sent only to the provider you choose,
          directly from this page. They are never written into project files, exports or the call
          log, and there is no rowtrace server.
        </div>

        <div className="panel-title mb-1">API keys</div>
        <div className="mb-3 flex gap-4 text-[12px]">
          <label className="flex items-center gap-1">
            <input type="radio" checked={mode === 'local'} onChange={() => setMode('local')} />{' '}
            Remember in this browser (localStorage)
          </label>
          <label className="flex items-center gap-1">
            <input
              type="radio"
              checked={mode === 'session'}
              onChange={() => setMode('session')}
              data-testid="session-only"
            />{' '}
            Session only (memory, gone on reload)
          </label>
        </div>
        <div className="space-y-4">
          {providers.map((p) => (
            <div key={p.id} className="rounded border border-slate-200 p-3">
              <div className="mb-2 font-medium">{p.label}</div>
              {p.requiresApiKey && (
                <Field label="API key">
                  <div className="flex gap-1">
                    <input
                      className="input font-mono"
                      type={reveal[p.id] ? 'text' : 'password'}
                      autoComplete="off"
                      spellCheck={false}
                      value={keys[p.id] ?? ''}
                      onChange={(e) => setKeys({ ...keys, [p.id]: e.target.value })}
                      data-testid={`key-${p.id}`}
                    />
                    <button
                      className="btn"
                      onClick={() => setReveal({ ...reveal, [p.id]: !reveal[p.id] })}
                    >
                      {reveal[p.id] ? 'hide' : 'show'}
                    </button>
                  </div>
                </Field>
              )}
              {!p.requiresApiKey && (
                <Field label="API key (optional)">
                  <input
                    className="input font-mono"
                    type="password"
                    autoComplete="off"
                    value={keys[p.id] ?? ''}
                    onChange={(e) => setKeys({ ...keys, [p.id]: e.target.value })}
                  />
                </Field>
              )}
              {p.configFields?.map((f) => (
                <div key={f.key} className="mt-2">
                  <Field label={f.label}>
                    <input
                      className="input font-mono"
                      placeholder={f.placeholder}
                      value={String(configs[p.id]?.[f.key] ?? '')}
                      onChange={(e) =>
                        setConfigs({
                          ...configs,
                          [p.id]: { ...configs[p.id], [f.key]: e.target.value },
                        })
                      }
                    />
                  </Field>
                </div>
              ))}
              {p.id === 'openai-compatible' && (
                <p className="mt-2 text-[11px] text-slate-500">
                  For a local model server such as Ollama, allow this page&apos;s origin, e.g.{' '}
                  <code className="rounded bg-slate-100 px-1">
                    OLLAMA_ORIGINS={location.origin} ollama serve
                  </code>
                  . Requests go straight from your browser to that server.
                </p>
              )}
            </div>
          ))}
        </div>

        <div className="panel-title mb-1 mt-4">Preview and approvals</div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Default preview sample size">
            <input
              type="number"
              min={1}
              max={10000}
              className="input"
              value={settings.sampleSize}
              onChange={(e) =>
                setLocal({ ...settings, sampleSize: Math.max(1, Number(e.target.value) || 25) })
              }
            />
          </Field>
          <Field label="Your name (for approvals)">
            <input
              className="input"
              value={settings.approverName}
              onChange={(e) => setLocal({ ...settings, approverName: e.target.value })}
            />
          </Field>
        </div>

        <div className="panel-title mb-1 mt-4">This browser</div>
        <ul className="text-[12px] text-slate-600">
          <li>
            Project storage:{' '}
            {fsKind === 'opfs'
              ? 'Origin Private File System'
              : fsKind === 'indexeddb'
                ? 'IndexedDB (OPFS unavailable)'
                : 'memory only (nothing persists)'}
          </li>
          <li>
            DuckDB {capabilities?.version || ''}: JSON{' '}
            {capabilities?.json ? 'available' : 'unavailable'}, Parquet{' '}
            {capabilities?.parquet ? 'available' : 'unavailable'}
            {capabilities?.extensionSource === 'self-hosted'
              ? ' (extensions served with this app)'
              : ''}
          </li>
        </ul>

        <div className="mt-5 flex items-center gap-2">
          <button
            className="btn btn-danger"
            onClick={() => {
              if (!confirm('Remove all API keys from this browser?')) return;
              clearKeys();
              setKeys({});
            }}
          >
            Forget all keys
          </button>
          <div className="flex-1" />
          <button className="btn" onClick={() => setSettingsOpen(false)}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save} data-testid="save-settings">
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
