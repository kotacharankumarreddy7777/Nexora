import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { audit } from './audit.js';
import { safeResolve } from './fsx.js';

const execFileAsync = promisify(execFile);

function log(action: string, detail: string, device?: string): void {
  audit(`db.${action}`, detail.slice(0, 300), device);
}

const DESTRUCTIVE = /\b(DROP\s+TABLE|DROP\s+DATABASE|TRUNCATE\s+TABLE|DELETE\s+FROM\s+\w+\s*;?\s*$|DELETE\s+FROM\s+\w+\s+WHERE\s+1\s*=\s*1)/i;

export function isDestructive(sql: string): boolean { return DESTRUCTIVE.test(sql); }

export type DbTable = { name: string; type: string };
export type DbColumn = { name: string; type: string; notnull: boolean; pk: boolean };

async function runSqlite(dbPath: string, sql: string, timeout = 30000): Promise<string> {
  const r = await execFileAsync('sqlite3', ['-json', dbPath, sql], { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  return r.stdout;
}

async function runSqliteReadonly(dbPath: string, sql: string): Promise<string> {
  const r = await execFileAsync('sqlite3', ['-readonly', '-json', dbPath, sql], { timeout: 15000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  return r.stdout;
}

export type SqliteInfo = { exists: boolean; sizeBytes: number; tables: DbTable[] };

export async function sqliteInfo(root: string, relPath: string): Promise<SqliteInfo> {
  const full = await safeResolve(root, relPath);
  let exists = true;
  let sizeBytes = 0;
  try { const st = await fs.stat(full); sizeBytes = st.size; } catch { exists = false; }
  if (!exists) return { exists: false, sizeBytes: 0, tables: [] };
  const raw = await runSqliteReadonly(full, "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name;");
  const tables = (JSON.parse(raw || '[]') as DbTable[]);
  return { exists, sizeBytes, tables };
}

export async function sqliteSchema(root: string, relPath: string, table: string): Promise<DbColumn[]> {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)) throw new Error('Invalid table name');
  const full = await safeResolve(root, relPath);
  const raw = await runSqliteReadonly(full, `PRAGMA table_info(${table});`);
  const rows = JSON.parse(raw || '[]') as { name: string; type: string; notnull: number; pk: number }[];
  return rows.map((r) => ({ name: r.name, type: r.type, notnull: !!r.notnull, pk: !!r.pk }));
}

export async function sqliteErDiagram(root: string, relPath: string): Promise<{ tables: { name: string; columns: DbColumn[] }[]; relations: { fromTable: string; fromColumn: string; toTable: string; toColumn: string }[] }> {
  const info = await sqliteInfo(root, relPath);
  const tables: { name: string; columns: DbColumn[] }[] = [];
  for (const t of info.tables.filter((x) => x.type === 'table')) {
    tables.push({ name: t.name, columns: await sqliteSchema(root, relPath, t.name).catch(() => []) });
  }
  const relations: { fromTable: string; fromColumn: string; toTable: string; toColumn: string }[] = [];
  for (const t of tables) {
    try {
      const full = await safeResolve(root, relPath);
      const raw = await runSqliteReadonly(full, `PRAGMA foreign_key_list(${t.name});`);
      const fks = JSON.parse(raw || '[]') as { from: string; table: string; to: string }[];
      for (const fk of fks) relations.push({ fromTable: t.name, fromColumn: fk.from, toTable: fk.table, toColumn: fk.to });
    } catch { /* ignore */ }
  }
  return { tables, relations };
}

export type SqlResult = { ok: boolean; columns: string[]; rows: Record<string, unknown>[]; error?: string; affected?: number };

export async function sqliteQuery(root: string, relPath: string, sql: string, confirmedDestructive = false, device?: string): Promise<SqlResult> {
  const destructive = isDestructive(sql);
  if (destructive && !confirmedDestructive) {
    return { ok: false, columns: [], rows: [], error: 'Destructive statement blocked. Confirm in the UI to run DROP/TRUNCATE/DELETE-all.' };
  }
  const full = await safeResolve(root, relPath);
  log(destructive ? 'query.destructive' : 'query', `${relPath}: ${sql.slice(0, 120)}`, device);
  try {
    const raw = destructive
      ? await runSqlite(full, sql)
      : await runSqliteReadonly(full, sql).catch(async () => runSqlite(full, sql));
    const text = (raw || '').trim();
    if (!text) return { ok: true, columns: [], rows: [] };
    const parsed = JSON.parse(text) as Record<string, unknown>[];
    const columns = parsed.length ? Object.keys(parsed[0]) : [];
    return { ok: true, columns, rows: parsed };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, columns: [], rows: [], error: ((err.stderr || err.stdout || err.message || 'sqlite error') as string).slice(0, 1200) };
  }
}

/* ---------------- PostgreSQL (via psql when present) ---------------- */
export type PgInfo = { available: boolean; detail: string; version: string };

export async function pgProbe(connectionString: string): Promise<PgInfo> {
  void connectionString;
  try {
    const r = await execFileAsync('psql', ['--version'], { timeout: 8000, windowsHide: true });
    return { available: true, detail: 'psql found', version: (r.stdout || '').trim() };
  } catch {
    return { available: false, detail: 'psql not installed on PATH (PostgreSQL client tools missing). Install PostgreSQL or add its bin folder to PATH.', version: '' };
  }
}

export async function pgQuery(connectionString: string, sql: string, confirmedDestructive = false, device?: string): Promise<SqlResult> {
  const destructive = isDestructive(sql);
  if (destructive && !confirmedDestructive) {
    return { ok: false, columns: [], rows: [], error: 'Destructive statement blocked. Confirm in the UI to proceed.' };
  }
  const probe = await pgProbe(connectionString);
  if (!probe.available) return { ok: false, columns: [], rows: [], error: probe.detail };
  log(destructive ? 'pg.destructive' : 'pg.query', sql.slice(0, 120), device);
  try {
    const r = await execFileAsync('psql', [connectionString, '-At', '-F', '|', '-c', sql], { timeout: 60000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
    const lines = (r.stdout || '').split(/\r?\n/).filter((l) => l.trim() !== '');
    const columns = lines[0] ? lines[0].split('|') : [];
    const rows = lines.slice(1).map((line) => {
      const cells = line.split('|');
      const obj: Record<string, string> = {};
      columns.forEach((c, i) => { obj[c] = cells[i] || ''; });
      return obj;
    });
    return { ok: true, columns, rows };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, columns: [], rows: [], error: ((err.stderr || err.stdout || err.message || 'psql error') as string).slice(0, 1200) };
  }
}

/* ---------------- Migrations (folder of .sql files) ---------------- */
export type MigrationFile = { name: string; applied: boolean };

export async function listMigrations(root: string, relDir: string): Promise<MigrationFile[]> {
  const full = await safeResolve(root, relDir);
  let names: string[] = [];
  try { names = (await fs.readdir(full)).filter((n) => n.toLowerCase().endsWith('.sql')).sort(); } catch { return []; }
  // Track applied versions in a sidecar JSON next to the migrations.
  let appliedSet = new Set<string>();
  try {
    const raw = await fs.readFile(path.join(full, '.applied.json'), 'utf8');
    appliedSet = new Set(JSON.parse(raw) as string[]);
  } catch { /* none applied yet */ }
  return names.map((name) => ({ name, applied: appliedSet.has(name) }));
}

export async function applyMigration(root: string, relDir: string, name: string, device?: string): Promise<{ ok: boolean; output: string }> {
  if (!/^[\w.-]+\.sql$/i.test(name)) throw new Error('Invalid migration file');
  const dirFull = await safeResolve(root, relDir);
  const full = path.join(dirFull, name);
  const sql = await fs.readFile(full, 'utf8');
  if (isDestructive(sql) && sql.length > 0 && /DROP\s+TABLE/i.test(sql)) {
    return { ok: false, output: 'Migration contains DROP TABLE — refused. Review and run manually if intended.' };
  }
  log('migration.apply', name, device);
  const statePath = path.join(dirFull, '.applied.json');
  let applied: string[] = [];
  try { applied = JSON.parse(await fs.readFile(statePath, 'utf8')) as string[]; } catch { applied = []; }
  if (!applied.includes(name)) applied.push(name);
  await fs.writeFile(statePath, JSON.stringify(applied, null, 2), 'utf8');
  return { ok: true, output: `Marked ${name} as applied (${sql.length} bytes). Execute its SQL via the SQL editor to apply to a live database.` };
}

/* ---------------- Docker ---------------- */
async function docker(args: string[], cwd?: string, timeout = 60000) {
  const r = await execFileAsync('docker', args, { cwd, timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  return r.stdout;
}

export type DockerStatus = { installed: boolean; daemonUp: boolean; version: string; composeVersion: string; detail: string };
export type DockerContainer = { id: string; name: string; image: string; status: string; ports: string };
export type DockerImage = { id: string; repository: string; tag: string; size: string };

export async function dockerStatus(): Promise<DockerStatus> {
  let version = '', composeVersion = '';
  try { version = (await docker(['--version'], undefined, 10000)).trim(); } catch { return { installed: false, daemonUp: false, version: '', composeVersion: '', detail: 'Docker CLI not found on PATH.' }; }
  try { composeVersion = (await docker(['compose', 'version'], undefined, 10000)).trim(); } catch { /* optional */ }
  try {
    await docker(['ps', '-q'], undefined, 15000);
    return { installed: true, daemonUp: true, version, composeVersion, detail: 'Daemon reachable.' };
  } catch {
    return { installed: true, daemonUp: false, version, composeVersion, detail: 'Docker CLI installed but the daemon is not running (open Docker Desktop).' };
  }
}

export async function dockerContainers(): Promise<DockerContainer[]> {
  const raw = await docker(['ps', '-a', '--format', '{{.ID}}|{{.Names}}|{{.Image}}|{{.Status}}|{{.Ports}}']);
  return raw.split(/\r?\n/).filter(Boolean).map((line) => {
    const [id, name, image, status, ports] = line.split('|');
    return { id, name, image, status, ports: ports || '' };
  });
}

export async function dockerImages(): Promise<DockerImage[]> {
  const raw = await docker(['images', '--format', '{{.ID}}|{{.Repository}}|{{.Tag}}|{{.Size}}']);
  return raw.split(/\r?\n/).filter(Boolean).map((line) => {
    const [id, repository, tag, size] = line.split('|');
    return { id, repository, tag, size };
  });
}

export async function dockerLogs(id: string, tail = 200): Promise<string> {
  if (!/^[A-Za-z0-9_.-]+$/.test(id)) throw new Error('Invalid container id');
  return docker(['logs', '--tail', String(Math.min(Math.max(tail, 1), 1000)), id]);
}

export async function dockerAction(action: 'start' | 'stop' | 'restart', id: string, device?: string): Promise<{ ok: boolean; output: string }> {
  if (!['start', 'stop', 'restart'].includes(action)) throw new Error('Invalid action');
  if (!/^[A-Za-z0-9_.-]+$/.test(id)) throw new Error('Invalid container id');
  log(`docker.${action}`, id, device);
  try {
    const out = await docker([action, id]);
    return { ok: true, output: out.trim() };
  } catch (e) {
    const err = e as { stderr?: string; stdout?: string; message?: string };
    return { ok: false, output: (err.stderr || err.stdout || err.message || '').slice(0, 1200) };
  }
}

export async function dockerCompose(root: string, relFile: string, action: 'up' | 'down' | 'ps', device?: string): Promise<{ ok: boolean; output: string }> {
  const full = await safeResolve(root, relFile);
  const cwd = path.dirname(full);
  log(`docker.compose.${action}`, relFile, device);
  try {
    const args = action === 'up' ? ['compose', '-f', path.basename(full), 'up', '-d'] : action === 'down' ? ['compose', '-f', path.basename(full), 'down'] : ['compose', '-f', path.basename(full), 'ps'];
    const out = await docker(args, cwd, 180000);
    return { ok: true, output: out.slice(0, 4000) };
  } catch (e) {
    const err = e as { stderr?: string; stdout?: string; message?: string };
    return { ok: false, output: ((err.stderr || '') + (err.stdout || '') || err.message || '').slice(0, 2000) };
  }
}

/* ---------------- REST client (agent-proxied) ---------------- */
export type HttpRequestSpec = {
  method: string; url: string; headers?: Record<string, string>; body?: string;
  auth?: { type: 'bearer' | 'basic' | 'none'; token?: string; username?: string; password?: string };
};
export type HttpResponse = { ok: boolean; status: number; statusText: string; headers: Record<string, string>; body: string; durationMs: number; error?: string };

export async function httpRequest(spec: HttpRequestSpec, device?: string): Promise<HttpResponse> {
  const started = Date.now();
  const method = (spec.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(method)) throw new Error('Unsupported method');
  let url: URL;
  try { url = new URL(spec.url); } catch { throw new Error('Invalid URL'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http/https URLs are allowed');
  const headers: Record<string, string> = { ...(spec.headers || {}) };
  if (spec.auth?.type === 'bearer' && spec.auth.token) headers.Authorization = `Bearer ${spec.auth.token}`;
  if (spec.auth?.type === 'basic' && spec.auth.username) {
    headers.Authorization = `Basic ${Buffer.from(`${spec.auth.username}:${spec.auth.password || ''}`).toString('base64')}`;
  }
  log('http.request', `${method} ${spec.url}`, device);
  try {
    const res = await fetch(url.toString(), {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : spec.body || undefined,
      redirect: 'follow',
    });
    const hdrs: Record<string, string> = {};
    res.headers.forEach((v, k) => { hdrs[k] = v; });
    const body = await res.text();
    return { ok: res.ok, status: res.status, statusText: res.statusText, headers: hdrs, body: body.slice(0, 200_000), durationMs: Date.now() - started };
  } catch (e) {
    return { ok: false, status: 0, statusText: '', headers: {}, body: '', durationMs: Date.now() - started, error: e instanceof Error ? e.message : String(e) };
  }
}
