# Lineage

Click a column header in the data preview (or call `getColumnLineage(dataset, column)` from
`@rowtrace/core`) to see where a column comes from, all the way back to the source files.

## How it works

SQL steps, and transform steps through their generated SQL, are parsed by DuckDB itself
(`json_serialize_sql`), and rowtrace walks the syntax tree:

- column references, including table aliases and qualified names,
- expressions (`amount * 1.2`, `upper(name)`, `CASE`, casts) → kind `expression`,
- aggregates (`sum`, `count(*)`, ...) → kind `aggregate`,
- joins (`ON` and `USING`), subqueries in `FROM`, CTEs (`WITH`), `UNION` / `UNION ALL` (by
  position, or by name),
- `SELECT *`, including `EXCLUDE`, `REPLACE` and `RENAME`,
- window functions (they depend on their partition and order columns).

When part of an expression cannot be resolved (for example lambdas), the column is marked
**partial** instead of guessed.

LLM output columns link to the columns used as `{{placeholders}}` in the prompt, and carry the
step signature, i.e. the exact prompt version that produced them. Columns passed through an LLM
step keep their direct lineage.

Plugin step types can describe their own lineage; without it their columns appear as unknown.

## In the browser

Lineage needs DuckDB's `json` extension. Builds made with `pnpm build` serve it themselves; if it
cannot be loaded the app says so and the rest keeps working.
