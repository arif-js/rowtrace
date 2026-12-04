/**
 * API keys live in this browser only: localStorage, or memory when "session only" is chosen.
 * They are never written into project files, exports or logs, and are sent only to the
 * provider they belong to.
 */
const KEYS = 'rowtrace.apiKeys';
const MODE = 'rowtrace.keyMode';
const PROVIDERS = 'rowtrace.providerConfig';
const SETTINGS = 'rowtrace.settings';

export type KeyMode = 'local' | 'session';

let memoryKeys: Record<string, string> = {};

export function getKeyMode(): KeyMode {
  return localStorage.getItem(MODE) === 'session' ? 'session' : 'local';
}

export function setKeyMode(mode: KeyMode) {
  const current = getAllKeys();
  localStorage.setItem(MODE, mode);
  if (mode === 'session') {
    memoryKeys = current;
    localStorage.removeItem(KEYS);
  } else {
    localStorage.setItem(KEYS, JSON.stringify(current));
    memoryKeys = {};
  }
}

export function getAllKeys(): Record<string, string> {
  if (getKeyMode() === 'session') return { ...memoryKeys };
  try {
    return JSON.parse(localStorage.getItem(KEYS) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function getApiKey(provider: string): string | undefined {
  return getAllKeys()[provider] || undefined;
}

export function setApiKey(provider: string, key: string) {
  const all = getAllKeys();
  if (key) all[provider] = key.trim();
  else delete all[provider];
  if (getKeyMode() === 'session') memoryKeys = all;
  else localStorage.setItem(KEYS, JSON.stringify(all));
}

export function clearKeys() {
  memoryKeys = {};
  localStorage.removeItem(KEYS);
}

export function getProviderConfig(provider: string): Record<string, unknown> {
  try {
    return (
      (
        JSON.parse(localStorage.getItem(PROVIDERS) ?? '{}') as Record<
          string,
          Record<string, unknown>
        >
      )[provider] ?? {}
    );
  } catch {
    return {};
  }
}

export function setProviderConfig(provider: string, config: Record<string, unknown>) {
  let all: Record<string, Record<string, unknown>> = {};
  try {
    all = JSON.parse(localStorage.getItem(PROVIDERS) ?? '{}');
  } catch {
    /* reset */
  }
  all[provider] = config;
  localStorage.setItem(PROVIDERS, JSON.stringify(all));
}

export interface AppSettings {
  sampleSize: number;
  approverName: string;
}

export function getSettings(): AppSettings {
  try {
    return {
      sampleSize: 25,
      approverName: '',
      ...(JSON.parse(localStorage.getItem(SETTINGS) ?? '{}') as Partial<AppSettings>),
    };
  } catch {
    return { sampleSize: 25, approverName: '' };
  }
}

export function setSettings(s: Partial<AppSettings>) {
  localStorage.setItem(SETTINGS, JSON.stringify({ ...getSettings(), ...s }));
}
