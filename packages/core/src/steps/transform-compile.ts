import type { TransformOp } from '../spec/schema.js';
import { quoteIdent } from '../util/sql.js';
import { RowtraceError } from '../util/errors.js';

function cols(names: string[]): string {
  return names.map(quoteIdent).join(', ');
}

function sortTerm(item: string | { column: string; desc?: boolean }): string {
  if (typeof item === 'string') {
    const desc = item.startsWith('-');
    return `${quoteIdent(desc ? item.slice(1) : item)} ${desc ? 'DESC' : 'ASC'}`;
  }
  return `${quoteIdent(item.column)} ${item.desc ? 'DESC' : 'ASC'}`;
}

function aggregateExpr(fn: string, column: string): string {
  const col = column === '*' ? '*' : quoteIdent(column);
  switch (fn) {
    case 'count':
      return `count(${col})`;
    case 'count_distinct':
      return `count(DISTINCT ${col})`;
    case 'string_agg':
      return `string_agg(${col}, ', ')`;
    default:
      if (column === '*')
        throw new RowtraceError(`aggregate ${fn} needs a column, not *`, 'transform.invalid');
      return `${fn}(${col})`;
  }
}

function compileOp(op: TransformOp, prev: string): string {
  const from = `FROM ${prev}`;
  if ('filter' in op) return `SELECT * ${from} WHERE (${op.filter})`;
  if ('select' in op) return `SELECT ${cols(op.select)} ${from}`;
  if ('drop' in op) return `SELECT * EXCLUDE (${cols(op.drop)}) ${from}`;
  if ('rename' in op) {
    const pairs = Object.entries(op.rename).map(([a, b]) => `${quoteIdent(a)} AS ${quoteIdent(b)}`);
    return `SELECT * RENAME (${pairs.join(', ')}) ${from}`;
  }
  if ('formula' in op) {
    const exprs = Object.entries(op.formula).map(
      ([name, expr]) => `(${expr}) AS ${quoteIdent(name)}`,
    );
    return `SELECT *, ${exprs.join(', ')} ${from}`;
  }
  if ('join' in op) {
    const pairs: [string, string][] = Array.isArray(op.on)
      ? op.on.map((c) => [c, c])
      : Object.entries(op.on);
    const cond = pairs.map(([l, r]) => `l.${quoteIdent(l)} = r.${quoteIdent(r)}`).join(' AND ');
    const right = op.columns
      ? op.columns.map((c) => `r.${quoteIdent(c)}`).join(', ')
      : `r.* EXCLUDE (${cols(pairs.map(([, r]) => r))})`;
    const how = (op.how ?? 'inner').toUpperCase();
    return `SELECT l.*, ${right} FROM ${prev} AS l ${how} JOIN ${quoteIdent(op.join)} AS r ON ${cond}`;
  }
  if ('group_by' in op) {
    const aggs = Object.entries(op.aggregate).map(([name, spec]) => {
      const [fn, column] = Object.entries(spec)[0]!;
      return `${aggregateExpr(fn, column)} AS ${quoteIdent(name)}`;
    });
    const keys = cols(op.group_by);
    const select = [keys, ...aggs].filter(Boolean).join(', ');
    return op.group_by.length
      ? `SELECT ${select} ${from} GROUP BY ${keys}`
      : `SELECT ${select} ${from}`;
  }
  if ('sort' in op) return `SELECT * ${from} ORDER BY ${op.sort.map(sortTerm).join(', ')}`;
  if ('limit' in op) return `SELECT * ${from} LIMIT ${op.limit}`;
  if ('dedupe' in op) {
    if (op.dedupe === true) return `SELECT DISTINCT * ${from}`;
    return `SELECT * ${from} QUALIFY row_number() OVER (PARTITION BY ${cols(op.dedupe)}) = 1`;
  }
  throw new RowtraceError(`unknown transform operation ${JSON.stringify(op)}`, 'transform.invalid');
}

/**
 * Compiles visual transform operations into one SELECT using a chain of CTEs. The result and
 * the column lineage both come from this SQL, so they always agree.
 */
export function compileTransform(input: string, ops: TransformOp[]): string {
  const ctes: string[] = [`_rt0 AS (SELECT * FROM ${quoteIdent(input)})`];
  ops.forEach((op, i) => {
    ctes.push(`_rt${i + 1} AS (${compileOp(op, `_rt${i}`)})`);
  });
  return `WITH ${ctes.join(',\n     ')}\nSELECT * FROM _rt${ops.length}`;
}

/** Datasets referenced by join operations. */
export function transformJoinInputs(ops: TransformOp[]): string[] {
  return ops.flatMap((op) => ('join' in op ? [op.join] : []));
}
