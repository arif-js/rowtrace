import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

const ID = 'virtual:rowtrace-demo';

/**
 * Bundles examples/support-tickets (including its pre-run .rowtrace log and cache) into a lazy
 * module, so the hosted app can open the demo without any server or API key.
 */
export function demoProject(dir: string): Plugin {
  const collect = (): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!existsSync(dir)) return out;
    const walk = (d: string) => {
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (!name.endsWith('.md') && name !== 'generate.mjs')
          out[relative(dir, p).split('\\').join('/')] = readFileSync(p).toString('base64');
      }
    };
    walk(dir);
    return out;
  };
  return {
    name: 'rowtrace-demo',
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    load(id) {
      if (id !== `\0${ID}`) return null;
      return `export default ${JSON.stringify(collect())};`;
    },
    // Not this.addWatchFile(dir): in dev, Vite resolves watch files as imports and a
    // directory cannot be resolved. Watch the folder and invalidate the module instead.
    configureServer(server) {
      server.watcher.add(dir);
      const onChange = (file: string) => {
        if (!file.startsWith(dir)) return;
        const mod = server.moduleGraph.getModuleById(`\0${ID}`);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
          server.ws.send({ type: 'full-reload' });
        }
      };
      server.watcher.on('change', onChange);
      server.watcher.on('add', onChange);
      server.watcher.on('unlink', onChange);
    },
  };
}
