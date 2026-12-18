import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDefaultRegistry, z, type PluginRegistry } from '@rowtrace/core';

/**
 * Builds the registry: built-ins plus plugin modules named with --plugins or ROWTRACE_PLUGINS.
 * A plugin module exports `default` (or `register`) as `(registry, { z }) => void | Promise<void>`;
 * `z` is core's zod, so a plugin file needs no dependencies of its own.
 * Plugins are never loaded implicitly from a project folder: opening someone else's project
 * must not run their code.
 */
export async function loadRegistry(modules: string[], cwd: string): Promise<PluginRegistry> {
  const registry = createDefaultRegistry();
  for (const m of modules) {
    const spec =
      m.startsWith('.') || isAbsolute(m) ? pathToFileURL(isAbsolute(m) ? m : join(cwd, m)).href : m;
    const mod = (await import(spec)) as { default?: unknown; register?: unknown };
    const fn = (typeof mod.default === 'function' ? mod.default : mod.register) as
      ((r: PluginRegistry, helpers: { z: typeof z }) => unknown) | undefined;
    if (typeof fn !== 'function')
      throw new Error(`plugin ${m} must export a default function (registry) => void`);
    await fn(registry, { z });
  }
  return registry;
}

export function pluginList(
  flag: string[] | undefined,
  env: Record<string, string | undefined>,
): string[] {
  return [
    ...(env.ROWTRACE_PLUGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    ...(flag ?? []),
  ];
}
