/**
 * Binary file storage for projects. OPFS (Origin Private File System) when available, with an
 * IndexedDB fallback. Everything stays in this browser profile.
 */
export interface BinaryFs {
  readonly kind: 'opfs' | 'indexeddb' | 'memory';
  read(path: string): Promise<Uint8Array | null>;
  write(path: string, data: Uint8Array | string): Promise<void>;
  append(path: string, text: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** All file paths starting with prefix. */
  list(prefix: string): Promise<string[]>;
  removeTree(prefix: string): Promise<void>;
}

const enc = new TextEncoder();
const toBytes = (d: Uint8Array | string) => (typeof d === 'string' ? enc.encode(d) : d);

function split(path: string): string[] {
  return path.split('/').filter(Boolean);
}

export class OpfsFs implements BinaryFs {
  readonly kind = 'opfs' as const;
  private locks = new Map<string, Promise<unknown>>();
  constructor(private readonly root: FileSystemDirectoryHandle) {}

  private async dir(parts: string[], create: boolean): Promise<FileSystemDirectoryHandle | null> {
    let d = this.root;
    for (const p of parts) {
      try {
        d = await d.getDirectoryHandle(p, { create });
      } catch {
        return null;
      }
    }
    return d;
  }

  /** Serialize writes per path so appends never interleave. */
  private lock<T>(path: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(path) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.locks.set(
      path,
      next.catch(() => undefined),
    );
    return next;
  }

  async read(path: string) {
    const parts = split(path);
    const d = await this.dir(parts.slice(0, -1), false);
    if (!d) return null;
    try {
      const fh = await d.getFileHandle(parts.at(-1)!);
      return new Uint8Array(await (await fh.getFile()).arrayBuffer());
    } catch {
      return null;
    }
  }

  write(path: string, data: Uint8Array | string) {
    return this.lock(path, async () => {
      const parts = split(path);
      const d = (await this.dir(parts.slice(0, -1), true))!;
      const fh = await d.getFileHandle(parts.at(-1)!, { create: true });
      const w = await fh.createWritable();
      await w.write(toBytes(data) as unknown as ArrayBuffer);
      await w.close();
    });
  }

  append(path: string, text: string) {
    return this.lock(path, async () => {
      const parts = split(path);
      const d = (await this.dir(parts.slice(0, -1), true))!;
      const fh = await d.getFileHandle(parts.at(-1)!, { create: true });
      const size = (await fh.getFile()).size;
      const w = await fh.createWritable({ keepExistingData: true });
      await w.seek(size);
      await w.write(enc.encode(text) as unknown as ArrayBuffer);
      await w.close();
    });
  }

  async remove(path: string) {
    const parts = split(path);
    const d = await this.dir(parts.slice(0, -1), false);
    await d?.removeEntry(parts.at(-1)!).catch(() => undefined);
  }

  async list(prefix: string) {
    const out: string[] = [];
    const walk = async (d: FileSystemDirectoryHandle, base: string) => {
      for await (const [name, h] of (
        d as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }
      ).entries()) {
        const p = base ? `${base}/${name}` : name;
        if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, p);
        else out.push(p);
      }
    };
    await walk(this.root, '');
    return out.filter((p) => p.startsWith(prefix)).sort();
  }

  async removeTree(prefix: string) {
    const parts = split(prefix);
    const d = await this.dir(parts.slice(0, -1), false);
    await d?.removeEntry(parts.at(-1)!, { recursive: true }).catch(() => undefined);
  }
}

export class IdbFs implements BinaryFs {
  readonly kind = 'indexeddb' as const;
  private db: Promise<IDBDatabase>;
  constructor(name = 'rowtrace') {
    this.db = new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('files');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  private async tx<T>(
    mode: IDBTransactionMode,
    fn: (s: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await this.db;
    return new Promise((resolve, reject) => {
      const t = db.transaction('files', mode);
      const req = fn(t.objectStore('files'));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async read(path: string) {
    const v = await this.tx<Uint8Array | undefined>(
      'readonly',
      (s) => s.get(path) as IDBRequest<Uint8Array | undefined>,
    );
    return v ?? null;
  }
  async write(path: string, data: Uint8Array | string) {
    await this.tx('readwrite', (s) => s.put(toBytes(data), path));
  }
  async append(path: string, text: string) {
    const prev = (await this.read(path)) ?? new Uint8Array();
    const add = enc.encode(text);
    const out = new Uint8Array(prev.length + add.length);
    out.set(prev);
    out.set(add, prev.length);
    await this.write(path, out);
  }
  async remove(path: string) {
    await this.tx('readwrite', (s) => s.delete(path));
  }
  async list(prefix: string) {
    const keys = await this.tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
    return (keys as string[]).filter((k) => k.startsWith(prefix)).sort();
  }
  async removeTree(prefix: string) {
    const p = prefix.endsWith('/') ? prefix : prefix + '/';
    for (const k of await this.list(p)) await this.remove(k);
  }
}

export class MemoryFs implements BinaryFs {
  readonly kind = 'memory' as const;
  readonly files = new Map<string, Uint8Array>();
  async read(path: string) {
    return this.files.get(path) ?? null;
  }
  async write(path: string, data: Uint8Array | string) {
    this.files.set(path, toBytes(data));
  }
  async append(path: string, text: string) {
    const prev = this.files.get(path) ?? new Uint8Array();
    const add = enc.encode(text);
    const out = new Uint8Array(prev.length + add.length);
    out.set(prev);
    out.set(add, prev.length);
    this.files.set(path, out);
  }
  async remove(path: string) {
    this.files.delete(path);
  }
  async list(prefix: string) {
    return [...this.files.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
  async removeTree(prefix: string) {
    const p = prefix.endsWith('/') ? prefix : prefix + '/';
    for (const k of await this.list(p)) this.files.delete(k);
  }
}

let fsPromise: Promise<BinaryFs> | null = null;

/** OPFS first, then IndexedDB, then memory (nothing persists). */
export function getFs(): Promise<BinaryFs> {
  if (!fsPromise) {
    fsPromise = (async () => {
      try {
        if (navigator.storage?.getDirectory) {
          const root = await navigator.storage.getDirectory();
          // Probe that writable streams work (some browsers expose OPFS without them).
          const probe = await root.getFileHandle('.probe', { create: true });
          if ('createWritable' in probe) {
            await root.removeEntry('.probe').catch(() => undefined);
            return new OpfsFs(root);
          }
        }
      } catch {
        /* fall through */
      }
      try {
        if (typeof indexedDB !== 'undefined') {
          const fs = new IdbFs();
          await fs.list('');
          return fs;
        }
      } catch {
        /* fall through */
      }
      return new MemoryFs();
    })();
  }
  return fsPromise;
}

const dec = new TextDecoder();

/** Adapts a BinaryFs subtree to core's text FileAdapter. */
export function textAdapter(fs: BinaryFs, root: string) {
  const p = (path: string) => `${root}/${path}`;
  return {
    async readText(path: string) {
      const b = await fs.read(p(path));
      return b ? dec.decode(b) : null;
    },
    writeText: (path: string, text: string) => fs.write(p(path), text),
    appendText: (path: string, text: string) => fs.append(p(path), text),
    remove: (path: string) => fs.remove(p(path)),
    async list(prefix: string) {
      return (await fs.list(p(prefix))).map((x) => x.slice(root.length + 1));
    },
  };
}
