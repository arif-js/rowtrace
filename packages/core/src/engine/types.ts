import type { FileFormat } from '../spec/schema.js';

export type Row = Record<string, unknown>;

export interface ColumnInfo {
  name: string;
  /** DuckDB logical type name, e.g. VARCHAR, BIGINT, DOUBLE, TIMESTAMP. */
  type: string;
}

export interface QueryResult {
  columns: ColumnInfo[];
  rows: Row[];
}

/** A file the engine should read. Platforms resolve paths their own way. */
export type FileRef =
  { kind: 'path'; path: string } | { kind: 'bytes'; name: string; bytes: Uint8Array };

export interface ReadRowsOptions {
  offset?: number;
  limit?: number;
  columns?: string[];
  orderBy?: string[];
}

/**
 * The only way steps touch data. The web implements it with DuckDB WASM in a worker, the CLI
 * with DuckDB for Node. Everything else in core is platform independent.
 */
export interface Engine {
  /** Load a file into table `table` (replacing it). */
  registerFile(
    table: string,
    file: FileRef,
    format: FileFormat,
    options?: Record<string, unknown>,
  ): Promise<void>;
  /** Run a read query. `params` bind to `?` placeholders. */
  query(sql: string, params?: unknown[]): Promise<QueryResult>;
  /** Materialize a SELECT into a table (CREATE OR REPLACE TABLE ... AS). */
  createTable(table: string, selectSql: string): Promise<void>;
  readRows(table: string, options?: ReadRowsOptions): Promise<Row[]>;
  /** Write rows into a table. mode 'create' replaces the table using `columns` as the schema. */
  writeRows(
    table: string,
    columns: ColumnInfo[],
    rows: Row[],
    mode: 'create' | 'append',
  ): Promise<void>;
  dropTable(table: string): Promise<void>;
  getSchema(table: string): Promise<ColumnInfo[]>;
  tableExists(table: string): Promise<boolean>;
  rowCount(table: string): Promise<number>;
  /** Serialize a table to file bytes (used by export steps and snapshots). */
  exportTable(table: string, format: FileFormat): Promise<Uint8Array>;
  /** Parse SQL to DuckDB's JSON AST (json_serialize_sql). Used for lineage and validation. */
  serializeSql(sql: string): Promise<unknown>;
}
