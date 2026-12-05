import * as duckdb from '@duckdb/duckdb-wasm';
import mvpWasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import mvpWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';

export interface DuckCapabilities {
  version: string;
  json: boolean;
  parquet: boolean;
  /** where extensions came from */
  extensionSource: 'self-hosted' | 'duckdb-default' | 'none';
  errors: string[];
}

export interface DuckHandle {
  db: duckdb.AsyncDuckDB;
  capabilities: DuckCapabilities;
}

/**
 * Starts DuckDB WASM in its own Web Worker; all query work happens there so the UI thread stays
 * responsive. The WASM files ship with the app (no CDN). The json and parquet extensions are
 * loaded from the app's own /duckdb-extensions folder when the build fetched them, otherwise
 * from DuckDB's default extension repository. Automatic extension loading is then disabled so
 * a missing extension fails cleanly instead of breaking the database.
 */
let instance: Promise<DuckHandle> | null = null;

export function getDuckDB(): Promise<DuckHandle> {
  if (!instance) instance = start();
  return instance;
}

async function start(): Promise<DuckHandle> {
  const abs = (u: string) => new URL(u, location.href).href;
  const bundles: duckdb.DuckDBBundles = {
    mvp: { mainModule: abs(mvpWasm), mainWorker: abs(mvpWorker) },
    eh: { mainModule: abs(ehWasm), mainWorker: abs(ehWorker) },
  };
  const bundle = await duckdb.selectBundle(bundles);
  const worker = new Worker(bundle.mainWorker!);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  await db.open({ query: { castBigIntToDouble: false } });
  const conn = await db.connect();
  const caps: DuckCapabilities = {
    version: '',
    json: false,
    parquet: false,
    extensionSource: 'none',
    errors: [],
  };
  try {
    caps.version = String(
      (await conn.query('SELECT version() AS v')).toArray()[0]?.toJSON().v ?? '',
    );
    let repo: string | null = null;
    try {
      const res = await fetch(abs('./duckdb-extensions/manifest.json'), { cache: 'no-cache' });
      if (res.ok) {
        const manifest = (await res.json()) as { version?: string };
        if (manifest.version === caps.version) repo = abs('./duckdb-extensions').replace(/\/$/, '');
        else
          caps.errors.push(
            `self-hosted extensions are for DuckDB ${manifest.version}, engine is ${caps.version}`,
          );
      }
    } catch {
      /* no manifest: default repository */
    }
    if (repo) await conn.query(`SET custom_extension_repository = '${repo.replace(/'/g, "''")}'`);
    caps.extensionSource = repo ? 'self-hosted' : 'duckdb-default';
    for (const ext of ['json', 'parquet'] as const) {
      try {
        await conn.query(`LOAD ${ext}`);
        caps[ext] = true;
      } catch (e) {
        caps.errors.push(`${ext}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
    await conn.query('SET autoinstall_known_extensions = false');
    await conn.query('SET autoload_known_extensions = false');
  } finally {
    await conn.close();
  }
  if (!caps.json && !caps.parquet) caps.extensionSource = 'none';
  return { db, capabilities: caps };
}

export { duckdb };
