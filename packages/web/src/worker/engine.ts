import type { AsyncDuckDB, AsyncDuckDBConnection } from '@duckdb/duckdb-wasm';
import {
  createTableSql,
  exportFileSql,
  insertSql,
  quoteIdent,
  readFileSql,
  RowtraceError,
  type ColumnInfo,
  type Engine,
  type FileFormat,
  type FileRef,
  type QueryResult,
  type ReadRowsOptions,
  type Row,
} from '@rowtrace/core';
import { getDuckDB, type DuckCapabilities, type DuckHandle } from './duckdb';

type ArrowTable = Awaited<ReturnType<AsyncDuckDBConnection['query']>>;

/** Converts DuckDB/Arrow values into plain JSON-friendly JS values. */
export function normalizeValue(value: unknown, type: string): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'bigint') {
    return value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER)
      ? Number(value)
      : value.toString();
  }
  const upper = type.toUpperCase();
  if (upper.startsWith('TIMESTAMP') && typeof value === 'number')
    return new Date(value).toISOString().replace('.000Z', 'Z');
  if (upper === 'DATE' && typeof value === 'number')
    return new Date(value).toISOString().slice(0, 10);
  if (upper.startsWith('DECIMAL') && typeof value === 'object') return Number(String(value));
  if (value instanceof Uint8Array) return `<${value.length} bytes>`;
  if (typeof value === 'object') {
    const v = value as { toJSON?: () => unknown; toArray?: () => unknown[] };
    if (typeof v.toJSON === 'function')
      return JSON.parse(
        JSON.stringify(v.toJSON(), (_k, x) => (typeof x === 'bigint' ? Number(x) : x)),
      );
    if (typeof v.toArray === 'function') return v.toArray();
  }
  return value;
}

function tableToRows(table: ArrowTable): QueryResult {
  const columns: ColumnInfo[] = table.schema.fields.map((f) => ({
    name: f.name,
    type: String(f.type),
  }));
  const rows: Row[] = [];
  const vectors = columns.map((_, i) => table.getChildAt(i));
  for (let r = 0; r < table.numRows; r++) {
    const row: Row = {};
    columns.forEach((c, i) => {
      row[c.name] = normalizeValue(vectors[i]?.get(r), c.type);
    });
    rows.push(row);
  }
  return { columns, rows };
}

let fileCounter = 0;

/** Engine implementation on DuckDB WASM. */
export class WasmEngine implements Engine {
  private conn: Promise<AsyncDuckDBConnection>;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly dbPromise: Promise<AsyncDuckDB>;
  readonly capabilities: Promise<DuckCapabilities>;

  constructor(handle: Promise<DuckHandle> = getDuckDB()) {
    this.dbPromise = handle.then((h) => h.db);
    this.capabilities = handle.then((h) => h.capabilities);
    this.conn = this.dbPromise.then((db) => db.connect());
  }

  private async need(ext: 'json' | 'parquet', what: string) {
    const caps = await this.capabilities;
    if (!caps[ext]) {
      throw new RowtraceError(
        `${what} needs the DuckDB ${ext} extension, which could not be loaded (${caps.errors.find((e) => e.startsWith(ext)) ?? 'unavailable'}). Self-hosted builds fetch it during "pnpm build"; see docs/self-hosting.md.`,
        'engine.extension',
      );
    }
  }

  /** Serializes statements on the single connection. */
  private run<T>(fn: (c: AsyncDuckDBConnection, db: AsyncDuckDB) => Promise<T>): Promise<T> {
    const next = this.queue.then(async () => fn(await this.conn, await this.dbPromise));
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async exec(sql: string, params?: unknown[]): Promise<ArrowTable> {
    return this.run(async (c) => {
      if (params && params.length) {
        const stmt = await c.prepare(sql);
        try {
          return await stmt.query(...params);
        } finally {
          await stmt.close();
        }
      }
      return c.query(sql);
    });
  }

  async registerFile(
    table: string,
    file: FileRef,
    format: FileFormat,
    options?: Record<string, unknown>,
  ) {
    if (file.kind !== 'bytes')
      throw new RowtraceError(
        `the browser engine needs file contents, got a path (${file.path})`,
        'engine.file',
      );
    if (format === 'parquet') await this.need('parquet', 'Reading Parquet files');
    if (format === 'json') await this.need('json', 'Reading JSON files');
    const ext = format === 'json' ? 'json' : format;
    const name = `rt_${++fileCounter}_${file.name.replace(/[^A-Za-z0-9_.-]/g, '_')}${file.name.endsWith(`.${ext}`) ? '' : `.${ext}`}`;
    const db = await this.dbPromise;
    await db.registerFileBuffer(name, file.bytes.slice());
    try {
      await this.exec(
        `CREATE OR REPLACE TABLE ${quoteIdent(table)} AS ${readFileSql(name, format, options)}`,
      );
    } finally {
      await db.dropFile(name).catch(() => undefined);
    }
  }

  async query(sql: string, params?: unknown[]): Promise<QueryResult> {
    return tableToRows(await this.exec(sql, params));
  }

  async createTable(table: string, selectSql: string) {
    await this.exec(`CREATE OR REPLACE TABLE ${quoteIdent(table)} AS ${selectSql}`);
  }

  async readRows(table: string, options: ReadRowsOptions = {}): Promise<Row[]> {
    const cols = options.columns?.length ? options.columns.map(quoteIdent).join(', ') : '*';
    const order = options.orderBy?.length ? options.orderBy.join(', ') : 'rowid';
    const limit =
      options.limit !== undefined ? ` LIMIT ${Math.max(0, Math.floor(options.limit))}` : '';
    const offset = options.offset ? ` OFFSET ${Math.max(0, Math.floor(options.offset))}` : '';
    return (
      await this.query(
        `SELECT ${cols} FROM ${quoteIdent(table)} ORDER BY ${order}${limit}${offset}`,
      )
    ).rows;
  }

  async writeRows(table: string, columns: ColumnInfo[], rows: Row[], mode: 'create' | 'append') {
    if (mode === 'create') await this.exec(createTableSql(table, columns));
    for (const stmt of insertSql(table, columns, rows)) await this.exec(stmt);
  }

  async dropTable(table: string) {
    await this.exec(`DROP TABLE IF EXISTS ${quoteIdent(table)}`);
  }

  async getSchema(table: string): Promise<ColumnInfo[]> {
    const r = await this.query(
      `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = ? AND table_schema = 'main' ORDER BY ordinal_position`,
      [table],
    );
    return r.rows.map((x) => ({ name: String(x.column_name), type: String(x.data_type) }));
  }

  async tableExists(table: string): Promise<boolean> {
    const r = await this.query(
      `SELECT count(*) AS n FROM information_schema.tables WHERE table_name = ? AND table_schema = 'main'`,
      [table],
    );
    return Number(r.rows[0]?.n ?? 0) > 0;
  }

  async rowCount(table: string): Promise<number> {
    const r = await this.query(`SELECT count(*) AS n FROM ${quoteIdent(table)}`);
    return Number(r.rows[0]?.n ?? 0);
  }

  async listTables(): Promise<string[]> {
    const r = await this.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'main' ORDER BY table_name`,
    );
    return r.rows.map((x) => String(x.table_name));
  }

  async exportTable(table: string, format: FileFormat): Promise<Uint8Array> {
    if (format === 'parquet') await this.need('parquet', 'Writing Parquet');
    if (format === 'json') await this.need('json', 'Writing JSON');
    const name = `rt_out_${++fileCounter}.${format}`;
    const db = await this.dbPromise;
    await this.exec(exportFileSql(table, name, format));
    try {
      return await db.copyFileToBuffer(name);
    } finally {
      await db.dropFile(name).catch(() => undefined);
    }
  }

  async serializeSql(sql: string): Promise<unknown> {
    await this.need('json', 'Parsing SQL (lineage and validation)');
    const r = await this.query(`SELECT json_serialize_sql(?::VARCHAR) AS ast`, [sql]);
    const ast = JSON.parse(String(r.rows[0]?.ast ?? '{}'));
    if (ast.error) throw new RowtraceError(`SQL error: ${ast.error_message}`, 'sql.parse');
    return ast;
  }

  /** Drops every table (used when switching projects). */
  async reset() {
    for (const t of await this.listTables()) await this.dropTable(t);
  }
}
