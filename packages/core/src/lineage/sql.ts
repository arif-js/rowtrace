import type { ColumnInfo } from '../engine/types.js';
import type { LineageContext, StepLineage } from '../plugins/types.js';
import type { ColumnLineage, ColumnRef, LineageKind } from './types.js';

/**
 * Column lineage from DuckDB's JSON AST (json_serialize_sql). Resolves aliases, expressions,
 * joins, SELECT * (with EXCLUDE / REPLACE / RENAME), aggregates, subqueries, set operations and
 * CTEs. Anything it cannot resolve marks the step's lineage as partial instead of guessing.
 */

type Json = Record<string, any>;

interface RelColumn {
  name: string;
  sources: ColumnRef[];
  kind: LineageKind;
  detail?: string;
}

interface Relation {
  columns: RelColumn[];
}

interface Binding {
  /** alias used to qualify columns (table name when no alias) */
  alias: string;
  relation: Relation;
}

const AGGREGATES = new Set([
  'count',
  'count_star',
  'sum',
  'avg',
  'mean',
  'min',
  'max',
  'median',
  'mode',
  'any_value',
  'first',
  'last',
  'string_agg',
  'group_concat',
  'list',
  'array_agg',
  'stddev',
  'stddev_samp',
  'stddev_pop',
  'variance',
  'var_samp',
  'var_pop',
  'quantile',
  'quantile_cont',
  'quantile_disc',
  'approx_count_distinct',
  'approx_quantile',
  'bool_and',
  'bool_or',
  'arg_min',
  'arg_max',
  'argmin',
  'argmax',
  'min_by',
  'max_by',
  'histogram',
  'product',
  'fsum',
  'kurtosis',
  'skewness',
  'entropy',
  'bit_and',
  'bit_or',
  'bit_xor',
  'corr',
  'covar_pop',
  'covar_samp',
  'regr_slope',
]);

class Resolver {
  partial = false;
  notes: string[] = [];

  constructor(private readonly inputs: Record<string, ColumnInfo[]>) {}

  note(msg: string) {
    this.partial = true;
    if (!this.notes.includes(msg)) this.notes.push(msg);
  }

  baseTable(name: string): Relation | undefined {
    const key = Object.keys(this.inputs).find((k) => k.toLowerCase() === name.toLowerCase());
    if (!key) return undefined;
    return {
      columns: this.inputs[key]!.map((c) => ({
        name: c.name,
        sources: [{ dataset: key, column: c.name }],
        kind: 'direct' as const,
      })),
    };
  }

  queryNode(node: Json, ctes: Map<string, Relation>): Relation {
    const scope = new Map(ctes);
    for (const entry of node.cte_map?.map ?? []) {
      const rel = this.queryNode(entry.value.query.node, scope);
      const aliases: string[] = entry.value.aliases ?? [];
      scope.set(
        String(entry.key).toLowerCase(),
        aliases.length ? renameColumns(rel, aliases) : rel,
      );
    }
    switch (node.type) {
      case 'SELECT_NODE':
        return this.selectNode(node, scope);
      case 'SET_OPERATION_NODE': {
        const left = this.queryNode(node.left, scope);
        const right = this.queryNode(node.right, scope);
        if (node.setop_type === 'UNION_BY_NAME') {
          const cols = new Map<string, RelColumn>();
          for (const c of [...left.columns, ...right.columns]) {
            const k = c.name.toLowerCase();
            const prev = cols.get(k);
            cols.set(k, prev ? merge(prev, c) : { ...c });
          }
          return { columns: [...cols.values()] };
        }
        if (left.columns.length !== right.columns.length)
          this.note('set operation with mismatched column counts');
        return {
          columns: left.columns.map((c, i) => (right.columns[i] ? merge(c, right.columns[i]!) : c)),
        };
      }
      default:
        this.note(`unsupported query node ${node.type}`);
        return { columns: [] };
    }
  }

  fromTable(t: Json | null, ctes: Map<string, Relation>): Binding[] {
    if (!t) return [];
    switch (t.type) {
      case 'EMPTY':
        return [];
      case 'BASE_TABLE': {
        const name = String(t.table_name);
        const rel = ctes.get(name.toLowerCase()) ?? this.baseTable(name);
        if (!rel) {
          this.note(`unknown table ${name}`);
          return [{ alias: t.alias || name, relation: { columns: [] } }];
        }
        const aliased = t.column_name_alias?.length ? renameColumns(rel, t.column_name_alias) : rel;
        return [{ alias: t.alias || name, relation: aliased }];
      }
      case 'SUBQUERY': {
        const rel = this.queryNode(t.subquery.node, ctes);
        const aliased = t.column_name_alias?.length ? renameColumns(rel, t.column_name_alias) : rel;
        return [{ alias: t.alias || '', relation: aliased }];
      }
      case 'JOIN': {
        const left = this.fromTable(t.left, ctes);
        const right = this.fromTable(t.right, ctes);
        const using: string[] = t.using_columns ?? [];
        if (using.length && right.length === 1) {
          // USING / NATURAL style joins: right side key columns are merged into the left ones
          const lower = using.map((u) => u.toLowerCase());
          const rightOnly = right[0]!.relation.columns.filter(
            (c) => !lower.includes(c.name.toLowerCase()),
          );
          const merged = left.map((b) => ({
            alias: b.alias,
            relation: {
              columns: b.relation.columns.map((c) => {
                const r = right[0]!.relation.columns.find(
                  (rc) => rc.name.toLowerCase() === c.name.toLowerCase(),
                );
                return r && lower.includes(c.name.toLowerCase()) ? merge(c, r) : c;
              }),
            },
          }));
          return [...merged, { alias: right[0]!.alias, relation: { columns: rightOnly } }];
        }
        return [...left, ...right];
      }
      default:
        this.note(`unsupported FROM clause ${t.type}`);
        return [{ alias: t.alias || '', relation: { columns: [] } }];
    }
  }

  selectNode(node: Json, ctes: Map<string, Relation>): Relation {
    const bindings = this.fromTable(node.from_table, ctes);
    const out: RelColumn[] = [];
    for (const item of node.select_list ?? []) {
      if (item.class === 'STAR') {
        out.push(...this.expandStar(item, bindings, ctes));
        continue;
      }
      const sources: ColumnRef[] = [];
      const info = { aggregate: false, window: false };
      this.collect(item, bindings, ctes, sources, info);
      const name = item.alias || defaultName(item);
      const kind: LineageKind =
        item.class === 'COLUMN_REF' && !item.alias && sources.length <= 1
          ? 'direct'
          : item.class === 'COLUMN_REF'
            ? 'direct'
            : info.aggregate
              ? 'aggregate'
              : 'expression';
      out.push({ name, sources: dedupe(sources), kind, detail: describe(item) });
    }
    return { columns: out };
  }

  expandStar(item: Json, bindings: Binding[], ctes: Map<string, Relation>): RelColumn[] {
    if (item.columns || item.expr) {
      this.note('COLUMNS(...) expressions are not resolved');
      return [];
    }
    const rel = item.relation_name ? String(item.relation_name).toLowerCase() : null;
    const chosen = rel ? bindings.filter((b) => b.alias.toLowerCase() === rel) : bindings;
    if (rel && chosen.length === 0) this.note(`unknown relation ${item.relation_name} in star`);
    const exclude = new Set<string>([
      ...(item.exclude_list ?? []).map((e: unknown) =>
        (typeof e === 'string' ? e : lastName(e)).toLowerCase(),
      ),
      ...(item.qualified_exclude_list ?? []).map((e: unknown) => lastName(e).toLowerCase()),
    ]);
    const renames = new Map<string, string>();
    for (const r of item.rename_list ?? [])
      renames.set(lastName(r.key).toLowerCase(), String(r.value));
    const replaces = new Map<string, Json>();
    for (const r of item.replace_list ?? []) replaces.set(String(r.key).toLowerCase(), r.value);
    const out: RelColumn[] = [];
    for (const b of chosen) {
      for (const c of b.relation.columns) {
        const k = c.name.toLowerCase();
        if (exclude.has(k)) continue;
        const replacement = replaces.get(k);
        if (replacement) {
          const sources: ColumnRef[] = [];
          const info = { aggregate: false, window: false };
          this.collect(replacement, bindings, ctes, sources, info);
          out.push({
            name: c.name,
            sources: dedupe(sources),
            kind: info.aggregate ? 'aggregate' : 'expression',
            detail: describe(replacement),
          });
          continue;
        }
        out.push({ ...c, name: renames.get(k) ?? c.name });
      }
    }
    return out;
  }

  resolveColumn(names: string[], bindings: Binding[]): RelColumn | undefined {
    const col = names[names.length - 1]!.toLowerCase();
    if (names.length >= 2) {
      const qual = names[names.length - 2]!.toLowerCase();
      const b = bindings.find((x) => x.alias.toLowerCase() === qual);
      const c = b?.relation.columns.find((x) => x.name.toLowerCase() === col);
      if (c) return c;
      // struct field access like s.field: try the first name as a column
    }
    const first = names[0]!.toLowerCase();
    for (const b of bindings) {
      const c = b.relation.columns.find((x) => x.name.toLowerCase() === first);
      if (c) return c;
    }
    return undefined;
  }

  collect(
    expr: unknown,
    bindings: Binding[],
    ctes: Map<string, Relation>,
    sources: ColumnRef[],
    info: { aggregate: boolean; window: boolean },
  ) {
    if (!expr || typeof expr !== 'object') return;
    if (Array.isArray(expr)) {
      for (const e of expr) this.collect(e, bindings, ctes, sources, info);
      return;
    }
    const node = expr as Json;
    if (node.class === 'COLUMN_REF') {
      const c = this.resolveColumn(node.column_names ?? [], bindings);
      if (c) {
        sources.push(...c.sources);
        if (c.kind === 'aggregate') info.aggregate = true;
      } else this.note(`could not resolve column ${(node.column_names ?? []).join('.')}`);
      return;
    }
    if (node.class === 'SUBQUERY') {
      const rel = this.queryNode(node.subquery.node, ctes);
      for (const c of rel.columns) sources.push(...c.sources);
      this.collect(node.child, bindings, ctes, sources, info);
      return;
    }
    if (node.class === 'LAMBDA') {
      this.note('lambda expressions are not resolved');
      return;
    }
    if (node.class === 'FUNCTION' && AGGREGATES.has(String(node.function_name).toLowerCase()))
      info.aggregate = true;
    if (node.class === 'WINDOW') info.window = true;
    for (const [k, v] of Object.entries(node)) {
      if (k === 'value' || k === 'type' || k === 'cast_type') continue;
      if (v && typeof v === 'object') this.collect(v, bindings, ctes, sources, info);
    }
  }
}

function lastName(e: unknown): string {
  if (typeof e === 'string') return e;
  const o = e as Json;
  if (Array.isArray(o?.column_names)) return o.column_names[o.column_names.length - 1];
  if (o?.column) return String(o.column);
  return String(o);
}

function renameColumns(rel: Relation, aliases: string[]): Relation {
  return { columns: rel.columns.map((c, i) => (aliases[i] ? { ...c, name: aliases[i]! } : c)) };
}

function merge(a: RelColumn, b: RelColumn): RelColumn {
  return {
    name: a.name,
    sources: dedupe([...a.sources, ...b.sources]),
    kind:
      a.kind === b.kind
        ? a.kind
        : a.kind === 'aggregate' || b.kind === 'aggregate'
          ? 'aggregate'
          : 'expression',
    ...(a.detail ? { detail: a.detail } : {}),
  };
}

function dedupe(refs: ColumnRef[]): ColumnRef[] {
  const seen = new Set<string>();
  return refs.filter((r) => {
    const k = `${r.dataset}\u0000${r.column}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function defaultName(item: Json): string {
  if (item.class === 'COLUMN_REF') return item.column_names[item.column_names.length - 1];
  if (item.class === 'FUNCTION') return `${item.function_name}(...)`;
  return describe(item) ?? 'expr';
}

function describe(item: Json): string | undefined {
  switch (item.class) {
    case 'COLUMN_REF':
      return item.column_names.join('.');
    case 'FUNCTION':
      return item.function_name === 'count_star'
        ? 'count(*)'
        : `${item.function_name}(${(item.children ?? []).map(describe).join(', ')})`;
    case 'CONSTANT':
      return JSON.stringify(item.value?.value ?? null);
    case 'CAST':
      return `CAST(${describe(item.child)} AS ${item.cast_type?.id})`;
    case 'CASE':
      return 'CASE ...';
    case 'WINDOW':
      return `${item.function_name}() OVER (...)`;
    case 'COMPARISON':
    case 'CONJUNCTION':
    case 'OPERATOR':
      return item.type?.toLowerCase();
    default:
      return item.class ? String(item.class).toLowerCase() : undefined;
  }
}

/**
 * Resolve column lineage for a query given the schemas of the datasets it reads.
 * `outputColumns` are the real result columns (used to name unaliased expressions).
 */
export function resolveSqlLineage(
  ast: unknown,
  inputSchemas: Record<string, ColumnInfo[]>,
  outputColumns?: ColumnInfo[],
): StepLineage {
  const root = ast as Json;
  if (!root || root.error) {
    const columns: Record<string, ColumnLineage> = {};
    for (const c of outputColumns ?? [])
      columns[c.name] = { column: c.name, kind: 'unknown', sources: [], partial: true };
    return { columns, partial: true, notes: [root?.error_message ?? 'query could not be parsed'] };
  }
  const resolver = new Resolver(inputSchemas);
  const statement = root.statements?.[0];
  const rel = statement ? resolver.queryNode(statement.node, new Map()) : { columns: [] };
  const columns: Record<string, ColumnLineage> = {};
  if (outputColumns && outputColumns.length) {
    if (rel.columns.length !== outputColumns.length)
      resolver.note('could not match every output column to the query');
    outputColumns.forEach((oc, i) => {
      const byPos =
        rel.columns.length === outputColumns.length
          ? rel.columns[i]
          : rel.columns.find((c) => c.name.toLowerCase() === oc.name.toLowerCase());
      columns[oc.name] = byPos
        ? {
            column: oc.name,
            kind: byPos.kind,
            sources: byPos.sources,
            ...(byPos.detail ? { detail: byPos.detail } : {}),
          }
        : { column: oc.name, kind: 'unknown', sources: [], partial: true };
    });
  } else {
    for (const c of rel.columns)
      columns[c.name] = {
        column: c.name,
        kind: c.kind,
        sources: c.sources,
        ...(c.detail ? { detail: c.detail } : {}),
      };
  }
  if (resolver.partial)
    for (const c of Object.values(columns))
      if (c.kind !== 'direct' || c.sources.length === 0) c.partial = true;
  return { columns, partial: resolver.partial, notes: resolver.notes };
}

/** Lineage for a SQL-backed step using the engine's parser. */
export async function sqlLineage(ctx: LineageContext, sql: string): Promise<StepLineage> {
  let ast: unknown;
  try {
    ast = await ctx.engine.serializeSql(sql.trim().replace(/;\s*$/, ''));
  } catch (e) {
    ast = { error: true, error_message: (e as Error).message };
  }
  return resolveSqlLineage(ast, ctx.inputSchemas, ctx.outputColumns);
}
