import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { DuckDBInstance, type DuckDBConnection, type DuckDBValue } from '@duckdb/node-api';
import {
  createTableSql,
  exportFileSql,
  insertSql,
  quoteIdent,
  quoteLiteral,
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

/** Same value conventions as the browser engine, so both produce identical outputs. */
export function normalizeValue(value: unknown, type: string): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'bigint') {
    return value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER)
      ? Number(value)
      : value.toString();
  }
  const upper = type.toUpperCase();
  if (value instanceof Date) {
    if (upper === 'DATE') return value.toISOString().slice(0, 10);
    return value.toISOString().replace('.000Z', 'Z');
  }
  if (value instanceof Uint8Array) return `<${value.length} bytes>`;
  if (Array.isArray(value)) return value.map((v) => normalizeValue(v, ''));
  if (typeof value === 'object') {
    return JSON.parse(JSON.stringify(value, (_k, x) => (typeof x === 'bigint' ? Number(x) : x)));
  }
  return value;
}

/** Engine implementation on DuckDB for Node (used by the CLI). */
export class NodeEngine implements Engine {
  private conn: Promise<DuckDBConnection>;
  private queue: Promise<unknown> = Promise.resolve();
  private tmp: string | null = null;
  private counter = 0;

  /**
   * @param path DuckDB database file, or ':memory:'
   * @param sandbox when given, DuckDB may only touch files under these directories (plus its own
   *   temp folder), and the setting is locked so pipeline SQL cannot change it. The CLI passes the
   *   project folder so a shared pipeline.yaml cannot read files elsewhere on the machine.
   */
  constructor(path = ':memory:', sandbox?: { allowedDirectories: string[] }) {
    this.conn = DuckDBInstance.create(path, {
      autoinstall_known_extensions: 'false',
    }).then(async (db) => {
      const c = await db.connect();
      if (sandbox) {
        const tmp = this.tmpDir();
        // both the given and the resolved form, since paths may pass through symlinks
        const all = [...sandbox.allowedDirectories, tmp].flatMap((d) => {
          try {
            return [d, realpathSync(d)];
          } catch {
            return [d];
          }
        });
        const dirs = [...new Set(all)].map((d) => quoteLiteral(d.endsWith(sep) ? d : d + sep));
        await c.run(`SET temp_directory = ${quoteLiteral(join(tmp, 'spill'))}`);
        await c.run(`SET allowed_directories = [${dirs.join(', ')}]`);
        await c.run('SET enable_external_access = false');
        await c.run('SET lock_configuration = true');
      }
      return c;
    });
  }

  private tmpDir() {
    if (!this.tmp) this.tmp = mkdtempSync(join(tmpdir(), 'rowtrace-'));
    return this.tmp;
  }

  private exec(sql: string, params?: unknown[]): Promise<QueryResult> {
    const next = this.queue.then(async () => {
      const c = await this.conn;
      const reader = await c.runAndReadAll(sql, params as DuckDBValue[] | undefined);
      const names = reader.columnNames();
      const types = reader.columnTypes().map((t) => t.toString());
      const columns = names.map((name, i) => ({ name, type: types[i] ?? '' }));
      const rows = reader.getRowObjectsJS().map((r) => {
        const out: Row = {};
        columns.forEach((col) => {
          out[col.name] = normalizeValue(r[col.name], col.type);
        });
        return out;
      });
      return { columns, rows };
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  async registerFile(
    table: string,
    file: FileRef,
    format: FileFormat,
    options?: Record<string, unknown>,
  ) {
    let path: string;
    if (file.kind === 'path') path = file.path;
    else {
      path = join(
        this.tmpDir(),
        `in_${++this.counter}_${file.name.replace(/[^A-Za-z0-9_.-]/g, '_')}`,
      );
      writeFileSync(path, file.bytes);
    }
    await this.exec(
      `CREATE OR REPLACE TABLE ${quoteIdent(table)} AS ${readFileSql(path, format, options)}`,
    );
  }

  query(sql: string, params?: unknown[]) {
    return this.exec(sql, params);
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
      await this.exec(`SELECT ${cols} FROM ${quoteIdent(table)} ORDER BY ${order}${limit}${offset}`)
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
    const r = await this.exec(
      `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = ? AND table_schema = 'main' ORDER BY ordinal_position`,
      [table],
    );
    return r.rows.map((x) => ({ name: String(x.column_name), type: String(x.data_type) }));
  }

  async tableExists(table: string): Promise<boolean> {
    const r = await this.exec(
      `SELECT count(*) AS n FROM information_schema.tables WHERE table_name = ? AND table_schema = 'main'`,
      [table],
    );
    return Number(r.rows[0]?.n ?? 0) > 0;
  }

  async rowCount(table: string): Promise<number> {
    const r = await this.exec(`SELECT count(*) AS n FROM ${quoteIdent(table)}`);
    return Number(r.rows[0]?.n ?? 0);
  }

  async listTables(): Promise<string[]> {
    const r = await this.exec(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'main' ORDER BY table_name`,
    );
    return r.rows.map((x) => String(x.table_name));
  }

  async exportTable(table: string, format: FileFormat): Promise<Uint8Array> {
    const path = join(this.tmpDir(), `out_${++this.counter}.${format}`);
    await this.exec(exportFileSql(table, path, format));
    try {
      return new Uint8Array(readFileSync(path));
    } finally {
      rmSync(path, { force: true });
    }
  }

  async serializeSql(sql: string): Promise<unknown> {
    const r = await this.exec(`SELECT json_serialize_sql(?::VARCHAR) AS ast`, [sql]);
    const ast = JSON.parse(String(r.rows[0]?.ast ?? '{}'));
    if (ast.error) throw new RowtraceError(`SQL error: ${ast.error_message}`, 'sql.parse');
    return ast;
  }

  async close() {
    const c = await this.conn;
    c.closeSync();
    if (this.tmp) rmSync(this.tmp, { recursive: true, force: true });
    this.tmp = null;
  }
}
