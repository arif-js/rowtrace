import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { BinaryFs } from './fs';

export interface ProjectMeta {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

const INDEX = 'projects.json';

export function projectRoot(id: string) {
  return `projects/${id}`;
}

export async function listProjects(fs: BinaryFs): Promise<ProjectMeta[]> {
  const b = await fs.read(INDEX);
  if (!b) return [];
  try {
    return (JSON.parse(strFromU8(b)) as ProjectMeta[]).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
  } catch {
    return [];
  }
}

async function saveIndex(fs: BinaryFs, list: ProjectMeta[]) {
  await fs.write(INDEX, JSON.stringify(list, null, 2));
}

export function newProjectId(): string {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export async function upsertProject(fs: BinaryFs, meta: ProjectMeta) {
  const list = (await listProjects(fs)).filter((p) => p.id !== meta.id);
  list.push(meta);
  await saveIndex(fs, list);
}

export async function touchProject(fs: BinaryFs, id: string, name?: string) {
  const list = await listProjects(fs);
  const p = list.find((x) => x.id === id);
  if (p) {
    p.updatedAt = new Date().toISOString();
    if (name) p.name = name;
    await saveIndex(fs, list);
  }
}

export async function deleteProject(fs: BinaryFs, id: string) {
  await fs.removeTree(projectRoot(id));
  await saveIndex(
    fs,
    (await listProjects(fs)).filter((p) => p.id !== id),
  );
}

/** Files of a project in zip layout: pipeline.yaml, data/..., .rowtrace/... */
export interface ProjectFiles {
  [path: string]: Uint8Array;
}

export async function writeProjectFiles(fs: BinaryFs, id: string, files: ProjectFiles) {
  for (const [path, bytes] of Object.entries(files)) {
    if (!isSafePath(path)) continue;
    await fs.write(`${projectRoot(id)}/${path}`, bytes);
  }
}

export function isSafePath(path: string): boolean {
  return (
    !path.startsWith('/') &&
    !path.split('/').some((p) => p === '..' || p === '') &&
    !path.includes('\\')
  );
}

/**
 * Builds a project zip: pipeline.yaml, data files and (optionally) the call log, run history,
 * row cache and approval snapshots. API keys are never part of a project.
 */
export async function exportProjectZip(
  fs: BinaryFs,
  id: string,
  includeLog: boolean,
): Promise<Uint8Array> {
  const root = projectRoot(id) + '/';
  const files: Record<string, Uint8Array> = {};
  for (const path of await fs.list(root)) {
    const rel = path.slice(root.length);
    const keep =
      rel === 'pipeline.yaml' ||
      rel.startsWith('data/') ||
      (includeLog &&
        (rel === '.rowtrace/calls.jsonl' ||
          rel === '.rowtrace/runs.jsonl' ||
          rel === '.rowtrace/cache.jsonl' ||
          rel.startsWith('.rowtrace/approvals/')));
    if (!keep) continue;
    const b = await fs.read(path);
    if (b) files[rel] = b;
  }
  files['.gitignore'] = strToU8('.rowtrace/\n');
  return zipSync(files, { level: 6 });
}

/** Reads a project zip. Accepts zips with a single top level folder too. */
export function readProjectZip(bytes: Uint8Array): ProjectFiles {
  const raw = unzipSync(bytes);
  const names = Object.keys(raw).filter((n) => !n.endsWith('/'));
  let prefix = '';
  if (!names.includes('pipeline.yaml')) {
    const candidate = names.find((n) => n.endsWith('/pipeline.yaml') && n.split('/').length === 2);
    if (!candidate) throw new Error('the zip does not contain a pipeline.yaml');
    prefix = candidate.slice(0, -'pipeline.yaml'.length);
  }
  const out: ProjectFiles = {};
  for (const n of names) {
    if (!n.startsWith(prefix)) continue;
    const rel = n.slice(prefix.length);
    if (!isSafePath(rel) || rel.startsWith('__MACOSX')) continue;
    if (rel === 'pipeline.yaml' || rel.startsWith('data/') || rel.startsWith('.rowtrace/'))
      out[rel] = raw[n]!;
  }
  return out;
}
