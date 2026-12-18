import { z, type PluginRegistry } from '@rowtrace/core';

/**
 * Register plugins for this build of the web app. Self-hosted copies can add step types,
 * providers, policies and source types here (see docs/plugins.md), then run `pnpm build`.
 * The hosted copy ships with the built-ins only.
 */
export function registerPlugins(registry: PluginRegistry, helpers: { z: typeof z } = { z }): void {
  void registry;
  void helpers;
}
