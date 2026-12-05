import fs from 'node:fs/promises';
import path from 'node:path';

const SKIP_DIRS = new Set(['node_modules', '.git', '.venv', 'dist', 'build', '.next', 'target', '__pycache__']);
const MAX_FILE_BYTES = 2_000_000;
const MAX_TREE_DEPTH = 6;
const MAX_SEARCH_FILES = 500;
const MAX_SEARCH_HITS = 200;

export type RootState = { root: string | undefined };

export function relOf(root: string, full: string): string {
  return path.relative(root, full).split(path.sep).join('/');
}

export async function safeResolve(root: string, rel: string): Promise<string> {
  const clean = String(rel || '').replace(/\\/g, '/');
  const full = path.resolve(root, '.' + (clean.startsWith('/') ? clean : '/' + clean));
  const rootReal = await fs.realpath(root).catch(() => path.resolve(root));
  // Symlink-aware containment: resolve the deepest existing ancestor.
  let probe = full;
  while (true) {
    try {
      const real = await fs.realpath(probe).catch(() => null);
      if (real) {
        const suffix = path.relative(probe, full);
        const candidate = path.join(real, suffix);
        if (candidate !== rootReal && !candidate.startsWith(rootReal + path.sep)) {
          throw new Error('Path escapes the selected workspace');
        }
        return candidate;
      }
    } catch (e) {
      if (e instanceof Error && e.message.includes('escapes')) throw e;
    }
    const parent = path.dirname(probe);
    if (parent === probe) throw new Error('Path escapes the selected workspace');
    probe = parent;
  }
}

export async function statSafe(root: string, rel: string) {
  const full = await safeResolve(root, rel);
  const st = await fs.stat(full);
  return { full, st };
}

export async function listTree(root: string): Promise<unknown[]> {
  async function walk(dir: string, depth: number): Promise<unknown[]> {
    if (depth > MAX_TREE_DEPTH) return [];
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return []; }
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    const out: unknown[] = [];
    for (const ent of entries) {
      if (SKIP_DIRS.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      const item: Record<string, unknown> = {
        name: ent.name,
        path: relOf(root, full),
        type: ent.isDirectory() ? 'directory' : 'file',
      };
      if (ent.isDirectory()) item.children = await walk(full, depth + 1);
      out.push(item);
    }
    return out;
  }
  return walk(root, 0);
}

export async function readTextFile(root: string, rel: string): Promise<string> {
  const full = await safeResolve(root, rel);
  const st = await fs.stat(full);
  if (!st.isFile()) throw new Error('Not a file');
  if (st.size > MAX_FILE_BYTES) throw new Error(`File exceeds ${MAX_FILE_BYTES} bytes`);
  return fs.readFile(full, 'utf8');
}

export async function writeTextFile(root: string, rel: string, content: string): Promise<string> {
  const full = await safeResolve(root, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, 'utf8');
  return full;
}

export async function createEntry(root: string, rel: string, kind: 'file' | 'directory'): Promise<string> {
  const full = await safeResolve(root, rel);
  if (kind === 'directory') {
    await fs.mkdir(full, { recursive: true });
  } else {
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, '', { flag: 'wx' }).catch(async (e: NodeJS.ErrnoException) => {
      if (e.code !== 'EEXIST') throw e;
    });
  }
  return full;
}

export async function renameEntry(root: string, from: string, to: string): Promise<string> {
  const src = await safeResolve(root, from);
  const dst = await safeResolve(root, to);
  await fs.mkdir(path.dirname(dst), { recursive: true });
  await fs.rename(src, dst);
  return dst;
}

export async function deleteEntry(root: string, rel: string): Promise<void> {
  const full = await safeResolve(root, rel);
  const st = await fs.stat(full);
  if (st.isDirectory()) await fs.rm(full, { recursive: true, force: true });
  else await fs.unlink(full);
}

export type SearchHit = { path: string; line: number; text: string; score: number };

export async function searchFiles(root: string, query: string): Promise<SearchHit[]> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const hits: SearchHit[] = [];
  let scanned = 0;
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > MAX_TREE_DEPTH || hits.length >= MAX_SEARCH_HITS || scanned >= MAX_SEARCH_FILES) return;
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (hits.length >= MAX_SEARCH_HITS || scanned >= MAX_SEARCH_FILES) return;
      if (SKIP_DIRS.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { await walk(full, depth + 1); continue; }
      if (!ent.isFile()) continue;
      scanned += 1;
      let text: string;
      try {
        const st = await fs.stat(full);
        if (st.size > MAX_FILE_BYTES) continue;
        text = await fs.readFile(full, 'utf8');
      } catch { continue; }
      if (text.includes('\u0000')) continue; // binary-ish
      const rel = relOf(root, full);
      const lines = text.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (hits.length >= MAX_SEARCH_HITS) return;
        const lower = line.toLowerCase();
        if (lower.includes(needle)) {
          hits.push({ path: rel, line: idx + 1, text: line.trim().slice(0, 200), score: lower.startsWith(needle) ? 2 : 1 });
        }
      });
      if (rel.toLowerCase().includes(needle) && hits.length < MAX_SEARCH_HITS) {
        hits.push({ path: rel, line: 1, text: '(filename match)', score: 3 });
      }
    }
  }
  await walk(root, 0);
  return hits.sort((a, b) => b.score - a.score);
}

export function isSkippedName(name: string): boolean { return SKIP_DIRS.has(name); }

export type FileMeta = { size: number; mtimeMs: number };

export async function fileMeta(root: string, rel: string): Promise<FileMeta> {
  const full = await safeResolve(root, rel);
  const st = await fs.stat(full);
  if (!st.isFile()) throw new Error('Not a file');
  return { size: st.size, mtimeMs: st.mtimeMs };
}

export async function writeIfUnchanged(
  root: string,
  rel: string,
  content: string,
  expectedMtimeMs: number,
): Promise<{ full: string; meta: FileMeta }> {
  const full = await safeResolve(root, rel);
  let current: FileMeta | null = null;
  try {
    const st = await fs.stat(full);
    if (st.isFile()) current = { size: st.size, mtimeMs: st.mtimeMs };
  } catch { /* new file */ }
  if (current && expectedMtimeMs > 0 && current.mtimeMs !== expectedMtimeMs) {
    const err = new Error('File changed on disk since it was opened') as Error & { code?: string; current?: FileMeta };
    err.code = 'CONFLICT';
    err.current = current;
    throw err;
  }
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, 'utf8');
  const st = await fs.stat(full);
  return { full, meta: { size: st.size, mtimeMs: st.mtimeMs } };
}

export type ReplaceResult = { replacements: number; files: string[] };

export async function replaceInFiles(root: string, query: string, replacement: string): Promise<ReplaceResult> {
  const needle = query;
  let replacements = 0;
  const files: string[] = [];
  if (!needle) return { replacements: 0, files: [] };
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > MAX_TREE_DEPTH) return;
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (SKIP_DIRS.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { await walk(full, depth + 1); continue; }
      if (!ent.isFile()) continue;
      let text: string;
      try {
        const st = await fs.stat(full);
        if (st.size > MAX_FILE_BYTES) continue;
        text = await fs.readFile(full, 'utf8');
      } catch { continue; }
      if (text.includes('\u0000') || !text.includes(needle)) continue;
      const parts = text.split(needle);
      const count = parts.length - 1;
      if (count > 0) {
        await fs.writeFile(full, parts.join(replacement), 'utf8');
        replacements += count;
        files.push(relOf(root, full));
      }
    }
  }
  await walk(root, 0);
  return { replacements, files };
}