/** Quote a SQL identifier for DuckDB. */
export function quoteIdent(name: string): string {
  return '"' + name.replace(/"/g, '""') + '"';
}

/** Quote a SQL string literal. */
export function quoteLiteral(value: string): string {
  return "'" + value.replace(/'/g, "''") + "'";
}

export const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Removes comments and the contents of string literals and quoted identifiers so that
 * keyword checks cannot be fooled by text inside them.
 */
export function stripSqlNoise(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i]!;
    const next = sql[i + 1];
    if (ch === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      out += ' ';
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
    } else if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      while (i < sql.length) {
        if (sql[i] === quote && sql[i + 1] === quote) i += 2;
        else if (sql[i] === quote) break;
        else i++;
      }
      i++;
      out += quote === "'" ? "''" : '""';
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

const FORBIDDEN =
  /\b(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|ATTACH|DETACH|COPY|EXPORT|IMPORT|INSTALL|LOAD|PRAGMA|SET|RESET|CALL|CHECKPOINT|VACUUM|TRUNCATE|GRANT|REVOKE|USE|BEGIN|COMMIT|ROLLBACK|MERGE|UPSERT)\b/i;

/**
 * Checks that SQL is a single read-only query (SELECT, WITH ... SELECT, VALUES, FROM-first).
 * Returns an error message, or null if the query is acceptable. Engines may additionally
 * validate with the database parser.
 */
export function checkSelectOnly(sql: string): string | null {
  const cleaned = stripSqlNoise(sql).trim().replace(/;\s*$/, '').trim();
  if (!cleaned) return 'SQL is empty';
  if (cleaned.includes(';')) return 'Only a single statement is allowed';
  const first = cleaned.match(/^\(*\s*([A-Za-z]+)/)?.[1]?.toUpperCase();
  if (!first || !['SELECT', 'WITH', 'FROM', 'VALUES', 'TABLE'].includes(first)) {
    return `Only SELECT or WITH queries are allowed (statement starts with ${first ?? 'nothing'})`;
  }
  const bad = cleaned.match(FORBIDDEN);
  if (bad) return `Keyword ${bad[1]!.toUpperCase()} is not allowed in a query step`;
  return null;
}
