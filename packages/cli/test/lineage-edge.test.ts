import { afterAll, describe, expect, it } from 'vitest';
import { getColumnLineage } from '@rowtrace/core';
import { project } from './helpers.js';

const p = project(
  `version: 1
name: edge
datasets:
  a: { path: a.csv }
  b: { path: b.csv }
steps:
  - id: u
    type: sql
    inputs: [a, b]
    output: unioned
    sql: SELECT x AS v FROM a UNION ALL SELECT y FROM b
  - id: sub
    type: sql
    inputs: [a]
    output: from_sub
    sql: SELECT t.doubled FROM (SELECT x * 2 AS doubled FROM a) t
  - id: win
    type: sql
    inputs: [a]
    output: ranked
    sql: SELECT x, row_number() OVER (PARTITION BY g ORDER BY x) AS rn FROM a
  - id: lam
    type: sql
    inputs: [a]
    output: lambdas
    sql: SELECT list_transform([x, x], k -> k + 1) AS l FROM a
`,
  { 'a.csv': 'x,g\n1,a\n2,b\n', 'b.csv': 'y\n5\n' },
);
afterAll(() => p.engine.close());
const L = (d: string, c: string) =>
  getColumnLineage({ pipeline: p.pipeline, registry: p.registry, engine: p.engine }, d, c);
const from = (g: Awaited<ReturnType<typeof L>>, k: string) =>
  g.edges
    .filter((e) => e.to === k)
    .map((e) => e.from)
    .sort();

describe('lineage edge cases', () => {
  it('runs', async () => {
    expect((await p.run()).run.status).toBe('ok');
  });
  it('UNION ALL takes columns from both sides by position', async () => {
    expect(from(await L('unioned', 'v'), 'unioned.v')).toEqual(['a.x', 'b.y']);
  });
  it('subqueries in FROM', async () => {
    const g = await L('from_sub', 'doubled');
    expect(from(g, 'from_sub.doubled')).toEqual(['a.x']);
  });
  it('window functions depend on partition and order columns', async () => {
    const g = await L('ranked', 'rn');
    expect(from(g, 'ranked.rn')).toEqual(['a.g', 'a.x']);
  });
  it('marks unresolvable expressions as partial instead of guessing', async () => {
    const g = await L('lambdas', 'l');
    expect(g.partial).toBe(true);
    expect(g.nodes['lambdas.l']?.partial).toBe(true);
  });
});
