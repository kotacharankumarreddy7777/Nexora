import fs from 'node:fs/promises';
import path from 'node:path';
import { audit } from './audit.js';
import { safeResolve } from './fsx.js';

const BACKUP_DIR = '.md1106-backups';

export type BackupInfo = { id: string; file: string; sizeBytes: number; created: string; note: string };

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

export async function listBackups(): Promise<BackupInfo[]> {
  const dir = path.resolve(process.cwd(), BACKUP_DIR);
  let names: string[] = [];
  try { names = await fs.readdir(dir); } catch { return []; }
  const out: BackupInfo[] = [];
  for (const name of names.filter((n) => n.endsWith('.db')).sort().reverse()) {
    try {
      const full = path.join(dir, name);
      const st = await fs.stat(full);
      out.push({ id: name.replace(/\.db$/, ''), file: name, sizeBytes: st.size, created: st.mtime.toISOString(), note: '' });
    } catch { /* skip */ }
  }
  return out;
}

export async function createBackup(root: string, relDbPath: string, note = '', device?: string): Promise<{ ok: boolean; backup?: BackupInfo; output: string }> {
  if (!root) return { ok: false, output: 'Select a project folder first (the folder containing the database).' };
  const src = await safeResolve(root, relDbPath || 'workspace.db');
  try { await fs.stat(src); } catch { return { ok: false, output: `Database not found: ${relDbPath || 'workspace.db'}` }; }
  const dir = path.resolve(process.cwd(), BACKUP_DIR);
  await fs.mkdir(dir, { recursive: true });
  const id = `workspace-${stamp()}`;
  const dest = path.join(dir, `${id}.db`);
  await fs.copyFile(src, dest);
  const st = await fs.stat(dest);
  audit('backup.create', `${id}.db (${st.size} bytes) ${note}`.slice(0, 200), device);
  if (note) {
    await fs.writeFile(path.join(dir, `${id}.note.txt`), note, 'utf8').catch(() => {});
  }
  return { ok: true, backup: { id, file: `${id}.db`, sizeBytes: st.size, created: st.mtime.toISOString(), note }, output: `Backup created: ${id}.db (${st.size} bytes)` };
}

export async function restoreBackup(root: string, backupId: string, device?: string): Promise<{ ok: boolean; output: string }> {
  if (!root) return { ok: false, output: 'Select the project folder first.' };
  if (!/^[\w.-]+$/.test(backupId)) return { ok: false, output: 'Invalid backup id.' };
  const dir = path.resolve(process.cwd(), BACKUP_DIR);
  const src = path.join(dir, `${backupId}.db`);
  try { await fs.stat(src); } catch { return { ok: false, output: `Backup not found: ${backupId}` }; }
  const dest = await safeResolve(root, 'workspace.db');
  const safety = path.join(dir, `pre-restore-${stamp()}.db`);
  try { await fs.copyFile(dest, safety); } catch { /* live DB may not exist yet */ }
  await fs.copyFile(src, dest);
  audit('backup.restore', `${backupId}.db -> workspace.db (safety copy kept)`, device);
  return { ok: true, output: `Restored ${backupId}.db. Previous live database kept as ${path.basename(safety)}.` };
}
