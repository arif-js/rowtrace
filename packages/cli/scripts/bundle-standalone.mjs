// Builds a standalone CLI that inlines @rowtrace/core, for publishing `rowtrace` without the
// @rowtrace scope (set ROWTRACE_PUBLISH_CORE=false in the publish workflow).
// Rewrites package.json: drops the @rowtrace/core dependency and adds core's own dependencies.
import { build } from 'esbuild';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkgPath = `${root}package.json`;
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const core = JSON.parse(readFileSync(`${root}../core/package.json`, 'utf8'));

const deps = { ...pkg.dependencies, ...core.dependencies };
delete deps['@rowtrace/core'];
const external = Object.keys(deps);

// Start from a clean dist: a previous `tsc` build leaves modules that import @rowtrace/core,
// which this package no longer depends on. Bundling into a dirty dist would ship those broken.
rmSync(`${root}dist`, { recursive: true, force: true });

await build({
  entryPoints: { bin: `${root}src/bin.ts`, index: `${root}src/index.ts` },
  outdir: `${root}dist`,
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  external,
  alias: { '@rowtrace/core': `${root}../core/src/index.ts` },
  sourcemap: true,
  logLevel: 'info',
});

pkg.dependencies = Object.fromEntries(Object.entries(deps).sort());
// esbuild emits no type declarations and the source types re-export @rowtrace/core, so the
// standalone package is JavaScript only.
delete pkg.types;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
console.log(
  'standalone build ready; package.json dependencies:',
  Object.keys(pkg.dependencies).join(', '),
);
