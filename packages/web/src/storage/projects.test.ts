import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { MemoryFs } from './fs';
import {
  exportProjectZip,
  isSafePath,
  listProjects,
  projectRoot,
  readProjectZip,
  upsertProject,
  writeProjectFiles,
} from './projects';

describe('project storage', () => {
  it('rejects unsafe paths', () => {
    expect(isSafePath('data/a.csv')).toBe(true);
    expect(isSafePath('../x')).toBe(false);
    expect(isSafePath('/etc/passwd')).toBe(false);
    expect(isSafePath('data/../../x')).toBe(false);
  });

  it('exports pipeline, data and optionally the log, never anything else', async () => {
    const fs = new MemoryFs();
    await upsertProject(fs, { id: 'p1', name: 'one', createdAt: 'x', updatedAt: 'x' });
    await writeProjectFiles(fs, 'p1', {
      'pipeline.yaml': strToU8('version: 1\nname: one\n'),
      'data/a.csv': strToU8('id\n1\n'),
      '.rowtrace/calls.jsonl': strToU8('{}\n'),
      '.rowtrace/state.json': strToU8('{}'),
      'tables/a.parquet': strToU8('x'),
    });
    expect((await listProjects(fs)).map((p) => p.id)).toEqual(['p1']);

    const without = Object.keys(unzipSync(await exportProjectZip(fs, 'p1', false))).sort();
    expect(without).toEqual(['.gitignore', 'data/a.csv', 'pipeline.yaml']);
    const withLog = Object.keys(unzipSync(await exportProjectZip(fs, 'p1', true))).sort();
    expect(withLog).toEqual(['.gitignore', '.rowtrace/calls.jsonl', 'data/a.csv', 'pipeline.yaml']);
    expect(projectRoot('p1')).toContain('p1');
  });

  it('reads zips with a top level folder and drops unsafe or unrelated entries', () => {
    const zip = zipSync({
      'proj/pipeline.yaml': strToU8('version: 1'),
      'proj/data/a.csv': strToU8('id\n'),
      'proj/notes.txt': strToU8('ignored'),
      'proj/../evil': strToU8('no'),
    });
    const files = readProjectZip(zip);
    expect(Object.keys(files).sort()).toEqual(['data/a.csv', 'pipeline.yaml']);
    expect(strFromU8(files['pipeline.yaml']!)).toBe('version: 1');
    expect(() => readProjectZip(zipSync({ 'x.txt': strToU8('') }))).toThrow(/pipeline.yaml/);
  });
});
