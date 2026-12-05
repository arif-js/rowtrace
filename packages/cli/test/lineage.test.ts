import { afterAll, describe, expect, it } from 'vitest';
import { getColumnLineage, type LineageGraph } from '@rowtrace/core';
import { project } from './helpers.js';

const FILES = {
  'data/orders.csv':
    'order_id,customer_id,amount,status\n1,10,20.5,paid\n2,11,7,refunded\n3,10,13,paid\n',
  'data/customers.csv':
    'id,name,email,region\n10,Ada,ada@example.com,eu\n11,Bo,bo@example.com,us\n',
};

const YAML = `version: 1
name: lineage
datasets:
  orders: { path: data/orders.csv }
  customers: { path: data/customers.csv }
steps:
  - id: enriched
    type: sql
    inputs: [orders, customers]
    output: orders_enriched
    sql: |
      SELECT o.order_id AS oid, c.name AS customer, o.amount * 1.2 AS gross, c.region
      FROM orders o JOIN customers c ON o.customer_id = c.id
  - id: by_region
    type: sql
    inputs: [orders_enriched]
    output: region_totals
    sql: |
      WITH paid AS (SELECT * FROM orders_enriched WHERE gross > 0)
      SELECT region, sum(gross) AS revenue, count(*) AS n FROM paid GROUP BY region
  - id: everything
    type: sql
    inputs: [customers]
    output: customers_copy
    sql: SELECT * EXCLUDE (email), upper(name) AS shout FROM customers
  - id: shaped
    type: transform
    inputs: [orders]
    output: orders_shaped
    ops:
      - filter: status = 'paid'
      - rename: { amount: total }
      - formula: { doubled: total * 2 }
      - group_by: [customer_id]
        aggregate: { spend: { sum: doubled } }
`;

const p = project(YAML, FILES);
afterAll(() => p.engine.close());

const lineage = async (ds: string, col: string) => {
  return getColumnLineage(
    { pipeline: p.pipeline, registry: p.registry, engine: p.engine },
    ds,
    col,
  );
};

function sourcesOf(g: LineageGraph, key: string): string[] {
  return g.edges
    .filter((e) => e.to === key)
    .map((e) => e.from)
    .sort();
}

describe('column lineage on DuckDB', () => {
  it('runs the pipeline', async () => {
    const out = await p.run();
    expect(out.run.status).toBe('ok');
    expect(await p.engine.rowCount('orders_enriched')).toBe(3);
  });

  it('follows aliases and joins to the source files', async () => {
    const g = await lineage('orders_enriched', 'customer');
    expect(g.nodes['orders_enriched.customer']?.kind).toBe('direct');
    expect(sourcesOf(g, 'orders_enriched.customer')).toEqual(['customers.name']);
    expect(g.nodes['customers.name']?.kind).toBe('source');
    expect(g.nodes['customers.name']?.file).toBe('data/customers.csv');
    expect(g.partial).toBe(false);
  });

  it('marks expressions', async () => {
    const g = await lineage('orders_enriched', 'gross');
    expect(g.nodes['orders_enriched.gross']?.kind).toBe('expression');
    expect(sourcesOf(g, 'orders_enriched.gross')).toEqual(['orders.amount']);
  });

  it('resolves through CTEs with SELECT * and aggregates', async () => {
    const g = await lineage('region_totals', 'revenue');
    expect(g.nodes['region_totals.revenue']?.kind).toBe('aggregate');
    expect(sourcesOf(g, 'region_totals.revenue')).toEqual(['orders_enriched.gross']);
    // and transitively to the raw file
    expect(g.nodes['orders.amount']?.kind).toBe('source');
    const region = await lineage('region_totals', 'region');
    expect(sourcesOf(region, 'region_totals.region')).toEqual(['orders_enriched.region']);
    expect(region.nodes['customers.region']).toBeDefined();
  });

  it('count(*) has no column sources', async () => {
    const g = await lineage('region_totals', 'n');
    expect(g.nodes['region_totals.n']?.kind).toBe('aggregate');
    expect(sourcesOf(g, 'region_totals.n')).toEqual([]);
  });

  it('expands SELECT * EXCLUDE', async () => {
    const schema = (await p.engine.getSchema('customers_copy')).map((c) => c.name);
    expect(schema).toEqual(['id', 'name', 'region', 'shout']);
    const g = await lineage('customers_copy', 'region');
    expect(sourcesOf(g, 'customers_copy.region')).toEqual(['customers.region']);
    const s = await lineage('customers_copy', 'shout');
    expect(s.nodes['customers_copy.shout']?.kind).toBe('expression');
    expect(sourcesOf(s, 'customers_copy.shout')).toEqual(['customers.name']);
  });

  it('works for transform steps (compiled SQL), including renames and formulas', async () => {
    const g = await lineage('orders_shaped', 'spend');
    expect(g.nodes['orders_shaped.spend']?.kind).toBe('aggregate');
    expect(sourcesOf(g, 'orders_shaped.spend')).toEqual(['orders.amount']);
    const k = await lineage('orders_shaped', 'customer_id');
    expect(sourcesOf(k, 'orders_shaped.customer_id')).toEqual(['orders.customer_id']);
  });
});
