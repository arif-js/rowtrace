// Downloads the DuckDB WASM extensions rowtrace needs (json, parquet) into public/ so the app
// serves them itself. Without this, DuckDB would fetch them from its extension CDN at runtime.
// Runs before `vite build`. A failed download only prints a warning: the app then falls back to
// DuckDB's default extension repository.
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const outRoot = join(here, '..', 'public', 'duckdb-extensions');
const wasmDir = dirname(require.resolve('@duckdb/duckdb-wasm/dist/duckdb-eh.wasm'));
const EXTENSIONS = ['json', 'parquet'];
const PLATFORMS = ['wasm_eh', 'wasm_mvp'];

function detectVersion() {
  if (process.env.DUCKDB_VERSION) return process.env.DUCKDB_VERSION;
  // The binary embeds its storage compatibility table; its newest entry is the engine version.
  const text = readFileSync(join(wasmDir, 'duckdb-eh.wasm')).toString('latin1');
  const versions = [...new Set(text.match(/v1\.\d+\.\d+(?=\0)/g) ?? [])];
  versions.sort((a, b) => {
    const pa = a.slice(1).split('.').map(Number);
    const pb = b.slice(1).split('.').map(Number);
    return pa[0] - pb[0] || pa[1] - pb[1] || pa[2] - pb[2];
  });
  return versions.at(-1);
}

const version = detectVersion();
if (!version) {
  console.warn('[duckdb-extensions] could not detect the DuckDB version; skipping');
  process.exit(0);
}
const manifestPath = join(outRoot, 'manifest.json');
if (
  existsSync(manifestPath) &&
  JSON.parse(readFileSync(manifestPath, 'utf8')).version === version &&
  !process.env.FORCE
) {
  console.log(`[duckdb-extensions] ${version} already present`);
  process.exit(0);
}
let ok = 0;
for (const platform of PLATFORMS) {
  for (const ext of EXTENSIONS) {
    const url = `https://extensions.duckdb.org/${version}/${platform}/${ext}.duckdb_extension.wasm`;
    const dest = join(outRoot, version, platform, `${ext}.duckdb_extension.wasm`);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
      ok++;
      console.log(`[duckdb-extensions] ${platform}/${ext} ok`);
    } catch (e) {
      console.warn(`[duckdb-extensions] could not download ${url}: ${e.message}`);
    }
  }
}
if (ok === EXTENSIONS.length * PLATFORMS.length) {
  writeFileSync(
    manifestPath,
    JSON.stringify({ version, platforms: PLATFORMS, extensions: EXTENSIONS }, null, 2),
  );
  console.log(`[duckdb-extensions] self-hosted extensions ready for DuckDB ${version}`);
} else {
  console.warn(
    '[duckdb-extensions] incomplete download; the app will use the default extension repository',
  );
}
