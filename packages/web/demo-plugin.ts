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
      this.addWatchFile(dir);
      return `export default ${JSON.stringify(collect())};`;
    },
  };
}
