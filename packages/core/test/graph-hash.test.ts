import { describe, expect, it } from 'vitest';
import {
  buildGraph,
  topoSort,
  upstreamClosure,
  downstreamClosure,
  canonicalJson,
  sha256Hex,
  stepContentHash,
  stepDefinitionHash,
  rowHash,
  Sha256,
} from '../src/index.js';
import { demo } from './fixtures.js';

describe('graph', () => {
  it('builds the DAG with dataset nodes and topological order', () => {
    const g = buildGraph(demo());
    expect(g.issues).toEqual([]);
    expect(g.order).toEqual(['@tickets_raw', 'clean', 'classify', 'summary']);
    expect(g.producers.get('tickets_tagged')).toBe('classify');
    expect(upstreamClosure(g, 'summary')).toEqual(['@tickets_raw', 'clean', 'classify']);
    expect(downstreamClosure(g, 'clean')).toEqual(['classify', 'summary']);
  });

  it('keeps declaration order among independent nodes', () => {
    const up = new Map([
      ['c', ['a']],
      ['b', []],
      ['a', []],
    ]);
    expect(topoSort(['c', 'b', 'a'], up)).toEqual(['b', 'a', 'c']);
  });

  it('returns null for cycles', () => {
    expect(
      topoSort(
        ['a', 'b'],
        new Map([
          ['a', ['b']],
          ['b', ['a']],
        ]),
      ),
    ).toBeNull();
  });
});

describe('hashing', () => {
  it('matches known SHA-256 vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256Hex('a'.repeat(1000))).toBe(
      '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3',
    );
    expect(sha256Hex('héllo wörld ✓')).toBe(sha256Hex(new TextEncoder().encode('héllo wörld ✓')));
  });

  it('hashes incrementally', () => {
    const h = new Sha256();
    for (let i = 0; i < 100; i++) h.update('0123456789'.repeat(7));
    expect(h.digestHex()).toBe(sha256Hex('0123456789'.repeat(700)));
  });

  it('canonical JSON ignores key order and undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: undefined, c: [1, { z: 1, y: 2 }] } })).toBe(
      '{"a":{"c":[1,{"y":2,"z":1}]},"b":1}',
    );
    expect(rowHash({ a: 1, b: 2 })).toBe(rowHash({ b: 2, a: 1 }));
  });

  it('step hash ignores description, ui and approval but not definition or inputs', () => {
    const step = demo().steps[0]!;
    const h = stepDefinitionHash(step);
    expect(stepDefinitionHash({ ...step, description: 'x', ui: { x: 1, y: 2 } })).toBe(h);
    expect(stepDefinitionHash({ ...step, sql: 'SELECT 2' })).not.toBe(h);
    expect(stepContentHash(step, ['a'])).not.toBe(stepContentHash(step, ['b']));
  });
});
