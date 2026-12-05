import { appendFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative, sep } from 'node:path';
import type { FileAdapter } from '@rowtrace/core';

/** FileAdapter over a directory on disk (paths are relative to `root`). */
export class NodeFileAdapter implements FileAdapter {
  constructor(private readonly root: string) {}
  private abs(p: string) {
    return join(this.root, p);
  }
  async readText(path: string) {
    try {
      return await readFile(this.abs(path), 'utf8');
    } catch {
      return null;
    }
  }
  async writeText(path: string, text: string) {
    await mkdir(dirname(this.abs(path)), { recursive: true });
    await writeFile(this.abs(path), text);
  }
  async appendText(path: string, text: string) {
    await mkdir(dirname(this.abs(path)), { recursive: true });
    await appendFile(this.abs(path), text);
  }
  async remove(path: string) {
    await rm(this.abs(path), { force: true, recursive: true });
  }
  async list(prefix: string) {
    const out: string[] = [];
    const walk = async (dir: string) => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const p = join(dir, e.name);
        if (e.isDirectory()) await walk(p);
        else out.push(relative(this.root, p).split(sep).join('/'));
      }
    };
    await walk(this.abs(prefix));
    return out.filter((p) => p.startsWith(prefix)).sort();
  }
}

/** Streams a file through SHA-256; undefined when it does not exist. */
export function hashFile(path: string): Promise<string | undefined> {
  if (!existsSync(path)) return Promise.resolve(undefined);
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(path)
      .on('data', (d) => h.update(d))
      .on('error', reject)
      .on('end', () => resolve(h.digest('hex')));
  });
}
