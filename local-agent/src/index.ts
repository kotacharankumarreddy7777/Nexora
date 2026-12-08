import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit, initAudit, listAudit } from './audit.js';
import { findDeviceByToken, listDevices, registerDevice, revokeDevice } from './security.js';
import {
  createEntry, deleteEntry, isSkippedName, listTree, readTextFile, relOf,
  renameEntry, safeResolve, searchFiles, writeTextFile, fileMeta, writeIfUnchanged, replaceInFiles,
} from './fsx.js';
import { getProcess, listProcesses, portStatus, runAllowed, startProcess, stopProcess } from './process.js';
import { gitBranches, gitDiffFile, gitDiffStat, gitLog, gitShow, gitStatus, isGitRepo } from './git.js';
import { detectTools } from './tools.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AGENT_DIR = path.resolve(__dirname, '..');
initAudit(AGENT_DIR);

const PORT = Number(process.env.AGENT_PORT || 4317);
const HOST = process.env.AGENT_HOST || '127.0.0.1';
const PAIRING_CODE = (process.env.AGENT_PAIRING_CODE || '').trim();
const BOOTSTRAP_TOKEN = (process.env.AGENT_TOKEN || '').trim();

const app = express();
const ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'];
app.use(cors({
  origin: (origin, cb) => {
    if (!origin || ORIGINS.includes(origin)) cb(null, true);
    else cb(new Error('Origin not allowed'));
  },
}));
app.use(express.json({ limit: '2mb' }));

type State = { root: string | undefined; deviceId: string | undefined };
const state: State = { root: undefined, deviceId: undefined };

function sendError(res: express.Response, e: unknown, status = 400) {
  const message = e instanceof Error ? e.message : String(e);
  res.status(status).json({ error: message });
}

function requireDevice(req: express.Request, res: express.Response, next: express.NextFunction) {
  const header = req.header('x-agent-token') || '';
  const device = findDeviceByToken(header);
  if (device) {
    (req as express.Request & { deviceId?: string }).deviceId = device.id;
    state.deviceId = device.id;
    next();
    return;
  }
  if (BOOTSTRAP_TOKEN && header === BOOTSTRAP_TOKEN) {
    (req as express.Request & { deviceId?: string }).deviceId = 'bootstrap';
    next();
    return;
  }
  audit('auth.denied', `${req.method} ${req.path}`, undefined);
  res.status(401).json({ error: 'Invalid or missing device token. Pair this device first.' });
}

function requireRoot(res: express.Response): string | undefined {
  if (!state.root) {
    res.status(400).json({ error: 'No project folder selected' });
    return undefined;
  }
  return state.root;
}

/* ---------------- Health & pairing ---------------- */
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    agent: 'nexora-local-agent',
    version: '2.0.0',
    pairedDevices: listDevices().filter((d) => !d.revoked).length,
    root: state.root || null,
    pairingRequired: !PAIRING_CODE && !BOOTSTRAP_TOKEN,
  });
});

app.post('/api/pair', (req, res) => {
  const code = String(req.body?.code || '');
  const name = String(req.body?.name || 'PWA device');
  if (!PAIRING_CODE) {
    res.status(400).json({ error: 'Pairing code not configured. Set AGENT_PAIRING_CODE in local-agent/.env and restart the agent.' });
    return;
  }
  if (code !== PAIRING_CODE) {
    audit('pair.denied', `name=${name.slice(0, 60)}`);
    res.status(401).json({ error: 'Incorrect pairing code' });
    return;
  }
  const { device, token } = registerDevice(name);
  audit('device.registered', `${device.name} (${device.id.slice(0, 8)})`, device.id);
  res.json({ ok: true, deviceId: device.id, token, name: device.name });
});

app.get('/api/devices', requireDevice, (_req, res) => {
  res.json(listDevices());
});

app.post('/api/devices/:id/revoke', requireDevice, (req, res) => {
  const ok = revokeDevice(req.params.id);
  audit('device.revoked', req.params.id, (req as express.Request & { deviceId?: string }).deviceId);
  if (!ok) { res.status(404).json({ error: 'Device not found' }); return; }
  res.json({ ok: true });
});

app.get('/api/audit', requireDevice, (req, res) => {
  const raw = Number(req.query.limit || 100);
  const limit = Number.isFinite(raw) ? Math.min(Math.max(raw, 1), 500) : 100;
  res.json(listAudit(limit));
});

/* ---------------- Folder selection & exploration ---------------- */
app.post('/api/select-folder', requireDevice, async (req, res) => {
  try {
    const folder = String(req.body?.folder || '');
    if (!folder) throw new Error('folder is required');
    const resolved = await fsp.realpath(path.resolve(folder));
    const st = await fsp.stat(resolved);
    if (!st.isDirectory()) throw new Error('Selected path is not a directory');
    state.root = resolved;
    audit('folder.selected', resolved, (req as express.Request & { deviceId?: string }).deviceId);
    res.json({ ok: true, root: resolved });
  } catch (e) { sendError(res, e); }
});

app.get('/api/root', requireDevice, (_req, res) => {
  res.json({ root: state.root || null });
});

app.get('/api/tree', requireDevice, async (_req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try { res.json(await listTree(root)); } catch (e) { sendError(res, e, 500); }
});

app.get('/api/list', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const rel = String(req.query.path || '');
    const dir = await safeResolve(root, rel);
    const st = await fsp.stat(dir);
    if (!st.isDirectory()) throw new Error('Path is not a directory');
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    const items = entries
      .filter((ent) => !isSkippedName(ent.name))
      .sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1))
      .map((ent) => ({ name: ent.name, path: relOf(root, path.join(dir, ent.name)), type: ent.isDirectory() ? 'directory' : 'file' }));
    res.json({ path: relOf(root, dir), items });
  } catch (e) { sendError(res, e); }
});

/* ---------------- File CRUD ---------------- */
app.get('/api/file', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const rel = String(req.query.path || '');
    const full = await safeResolve(root, rel);
    const st = await fsp.stat(full);
    if (!st.isFile()) throw new Error('Not a file');
    res.type('text/plain; charset=utf-8').send(await readTextFile(root, rel));
  } catch (e) { sendError(res, e); }
});

app.put('/api/file', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const rel = String(req.body?.path || '');
    const content = String(req.body?.content ?? '');
    const full = await writeTextFile(root, rel, content);
    audit('file.write', rel, (req as express.Request & { deviceId?: string }).deviceId);
    res.json({ ok: true, path: relOf(root, full) });
  } catch (e) { sendError(res, e); }
});

app.post('/api/file/create', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const rel = String(req.body?.path || '');
    const kind = req.body?.kind === 'directory' ? 'directory' : 'file';
    const full = await createEntry(root, rel, kind);
    audit(`file.create.${kind}`, rel, (req as express.Request & { deviceId?: string }).deviceId);
    res.json({ ok: true, path: relOf(root, full) });
  } catch (e) { sendError(res, e); }
});

app.post('/api/file/rename', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const from = String(req.body?.from || '');
    const to = String(req.body?.to || '');
    const dst = await renameEntry(root, from, to);
    audit('file.rename', `${from} -> ${to}`, (req as express.Request & { deviceId?: string }).deviceId);
    res.json({ ok: true, path: relOf(root, dst) });
  } catch (e) { sendError(res, e); }
});

app.post('/api/file/move', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const from = String(req.body?.from || '');
    const to = String(req.body?.to || '');
    await safeResolve(root, to);
    const dst = await renameEntry(root, from, to);
    audit('file.move', `${from} -> ${to}`, (req as express.Request & { deviceId?: string }).deviceId);
    res.json({ ok: true, path: relOf(root, dst) });
  } catch (e) { sendError(res, e); }
});

app.delete('/api/file', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const rel = String(req.query.path || req.body?.path || '');
    const confirm = String(req.query.confirm || req.body?.confirm || '');
    if (confirm !== 'DELETE') {
      res.status(400).json({ error: 'Destructive action requires confirmation: pass confirm=DELETE' });
      return;
    }
    await deleteEntry(root, rel);
    audit('file.delete', rel, (req as express.Request & { deviceId?: string }).deviceId);
    res.json({ ok: true, deleted: rel });
  } catch (e) { sendError(res, e); }
});

/* ---------------- Search ---------------- */
app.get('/api/file-meta', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const rel = String(req.query.path || '');
    res.json(await fileMeta(root, rel));
  } catch (e) { sendError(res, e); }
});

app.put('/api/file-safe', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const rel = String(req.body?.path || '');
    const content = String(req.body?.content ?? '');
    const expected = Number(req.body?.expectedMtimeMs || 0);
    const { full, meta } = await writeIfUnchanged(root, rel, content, expected);
    audit('file.write.safe', rel, (req as any).deviceId);
    res.json({ ok: true, path: relOf(root, full), meta });
  } catch (e) {
    const err = e as Error & { code?: string; current?: unknown };
    if (err.code === 'CONFLICT') {
      res.status(409).json({ error: err.message, conflict: true, current: err.current });
      return;
    }
    sendError(res, e);
  }
});

app.post('/api/search-replace', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const q = String(req.body?.query || '');
    const replacement = String(req.body?.replacement ?? '');
    if (!q) throw new Error('query is required');
    const result = await replaceInFiles(root, q, replacement);
    audit('search.replace', `${q} -> ${replacement} (${result.replacements})`.slice(0, 200), (req as any).deviceId);
    res.json(result);
  } catch (e) { sendError(res, e); }
});

app.get('/api/git/show', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const spec = String(req.query.spec || '');
    if (!spec) throw new Error('spec is required');
    res.type('text/plain; charset=utf-8').send(await gitShow(root, spec));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/git/diff-file', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const rel = String(req.query.path || '');
    res.type('text/plain; charset=utf-8').send(await gitDiffFile(root, rel));
  } catch (e) { sendError(res, e, 500); }
});
app.get('/api/search', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const q = String(req.query.q || '');
    res.json(await searchFiles(root, q));
  } catch (e) { sendError(res, e); }
});

/* ---------------- Watching (polling diff) ---------------- */
type WatchEntry = { size: number; mtimeMs: number };
let watchSnapshot = new Map<string, WatchEntry>();
let pendingEvents: { path: string; change: string }[] = [];
let watchTimer: NodeJS.Timeout | null = null;
const watchListeners = new Set<(events: { path: string; change: string }[]) => void>();

async function snapshotTree(root: string): Promise<Map<string, WatchEntry>> {
  const next = new Map<string, WatchEntry>();
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 6) return;
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (isSkippedName(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { await walk(full, depth + 1); continue; }
      try {
        const st = await fsp.stat(full);
        next.set(relOf(root, full), { size: st.size, mtimeMs: st.mtimeMs });
      } catch { /* vanished */ }
    }
  }
  await walk(root, 0);
  return next;
}

function diffSnapshots(prev: Map<string, WatchEntry>, next: Map<string, WatchEntry>) {
  const events: { path: string; change: string }[] = [];
  for (const [p, meta] of next) {
    const old = prev.get(p);
    if (!old) events.push({ path: p, change: 'created' });
    else if (old.size !== meta.size || old.mtimeMs !== meta.mtimeMs) events.push({ path: p, change: 'modified' });
  }
  for (const p of prev.keys()) {
    if (!next.has(p)) events.push({ path: p, change: 'deleted' });
  }
  return events;
}

async function tickWatch() {
  if (!state.root) return;
  try {
    const next = await snapshotTree(state.root);
    const events = diffSnapshots(watchSnapshot, next);
    watchSnapshot = next;
    if (events.length) {
      pendingEvents.push(...events);
      audit('watch.events', events.map((e) => `${e.change}:${e.path}`).join(', ').slice(0, 200));
      for (const fn of watchListeners) fn(events);
    }
  } catch { /* keep polling */ }
}

app.post('/api/watch/start', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    watchSnapshot = await snapshotTree(root);
    if (watchTimer) clearInterval(watchTimer);
    watchTimer = setInterval(() => { void tickWatch(); }, 1500);
    watchTimer.unref?.();
    audit('watch.started', root, (req as express.Request & { deviceId?: string }).deviceId);
    res.json({ ok: true, files: watchSnapshot.size });
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/watch/stop', requireDevice, (req, res) => {
  if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
  audit('watch.stopped', state.root || '', (req as express.Request & { deviceId?: string }).deviceId);
  res.json({ ok: true });
});

app.get('/api/watch/events', requireDevice, async (_req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const next = await snapshotTree(root);
    const fresh = diffSnapshots(watchSnapshot, next);
    watchSnapshot = next;
    const all = [...pendingEvents, ...fresh];
    pendingEvents = [];
    res.json(all);
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/watch/stream', requireDevice, (req, res) => {
  if (!state.root) { res.status(400).json({ error: 'No project folder selected' }); return; }
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write(`data: ${JSON.stringify({ type: 'connected', root: state.root })}\n\n`);
  const listener = (events: { path: string; change: string }[]) => {
    res.write(`data: ${JSON.stringify({ type: 'events', events })}\n\n`);
  };
  watchListeners.add(listener);
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25000);
  heartbeat.unref?.();
  req.on('close', () => {
    watchListeners.delete(listener);
    clearInterval(heartbeat);
    res.end();
  });
});

/* ---------------- Terminal & processes ---------------- */
app.post('/api/command', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const command = String(req.body?.command || '');
    const args = Array.isArray(req.body?.args) ? (req.body.args as unknown[]).map(String) : [];
    const result = await runAllowed(command, args, root);
    audit('command.run', `${command} ${args.join(' ')}`.slice(0, 200), (req as express.Request & { deviceId?: string }).deviceId);
    res.json(result);
  } catch (e) { sendError(res, e, 403); }
});

app.post('/api/processes', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const command = String(req.body?.command || '');
    const args = Array.isArray(req.body?.args) ? (req.body.args as unknown[]).map(String) : [];
    const proc = startProcess(command, args, root);
    audit('process.start', `${command} ${args.join(' ')} [${proc.id}]`.slice(0, 200), (req as express.Request & { deviceId?: string }).deviceId);
    const { child: _drop, ...pub } = proc;
    res.json({ ok: true, process: pub });
  } catch (e) { sendError(res, e, 403); }
});

app.get('/api/processes', requireDevice, (_req, res) => {
  res.json(listProcesses());
});

app.get('/api/processes/:id', requireDevice, (req, res) => {
  const proc = getProcess(req.params.id);
  if (!proc) { res.status(404).json({ error: 'Process not found' }); return; }
  const { child: _drop, ...pub } = proc;
  res.json(pub);
});

app.post('/api/processes/:id/stop', requireDevice, (req, res) => {
  const ok = stopProcess(req.params.id);
  audit('process.stop', req.params.id, (req as express.Request & { deviceId?: string }).deviceId);
  res.json({ ok });
});

app.get('/api/ports/:port', requireDevice, async (req, res) => {
  const port = Number(req.params.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    res.status(400).json({ error: 'Invalid port' });
    return;
  }
  res.json(await portStatus(port));
});

app.post('/api/devserver/start', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const script = String(req.body?.script || 'dev');
    if (!/^[a-z0-9:_-]+$/i.test(script)) throw new Error('Invalid script name');
    const proc = startProcess('npm', ['run', script], root);
    audit('devserver.start', `npm run ${script} [${proc.id}]`, (req as express.Request & { deviceId?: string }).deviceId);
    const { child: _drop, ...pub } = proc;
    res.json({ ok: true, process: pub, script });
  } catch (e) { sendError(res, e, 403); }
});

/* ---------------- Git ---------------- */
app.get('/api/git/status', requireDevice, async (_req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    if (!(await isGitRepo(root))) { res.json({ isRepo: false }); return; }
    res.json({ isRepo: true, ...(await gitStatus(root)) });
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/git/log', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    if (!(await isGitRepo(root))) { res.json([]); return; }
    res.json(await gitLog(root, Number(req.query.limit || 10)));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/git/branches', requireDevice, async (_req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    if (!(await isGitRepo(root))) { res.json([]); return; }
    res.json(await gitBranches(root));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/git/diff-stat', requireDevice, async (_req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    if (!(await isGitRepo(root))) { res.json({ stat: '' }); return; }
    res.json({ stat: await gitDiffStat(root) });
  } catch (e) { sendError(res, e, 500); }
});

/* ---------------- Tools & status ---------------- */
app.get('/api/tools', requireDevice, async (_req, res) => {
  try { res.json(await detectTools()); } catch (e) { sendError(res, e, 500); }
});

app.get('/api/status', requireDevice, async (_req, res) => {
  res.json({
    agent: 'nexora-local-agent',
    version: '2.0.0',
    host: HOST,
    port: PORT,
    root: state.root || null,
    pairingConfigured: Boolean(PAIRING_CODE),
    devices: listDevices().filter((d) => !d.revoked).length,
    watching: Boolean(watchTimer),
    processes: listProcesses().filter((p) => p.status === 'running').length,
    vscode: { installed: !!(await findVsCode()), codePath: await findVsCode() },
  });
});

/* ---------------- .NET / Visual Studio tooling ---------------- */
app.get('/api/dotnet/solution', requireDevice, async (_req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { inspectSolution, listCsproj } = await import('./dotnet.js');
    const solution = await inspectSolution(root);
    const projects = await listCsproj(root);
    res.json({ solution, projects });
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/dotnet/project', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { inspectProject, listCsproj } = await import('./dotnet.js');
    const rel = String(req.query.path || '');
    const target = rel || (await listCsproj(root))[0] || '';
    if (!target) { res.status(404).json({ error: 'No .csproj found in the selected folder' }); return; }
    res.json(await inspectProject(root, target));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/dotnet/sdks', requireDevice, async (_req, res) => {
  try {
    const { dotnetSdks, dotnetWorkloads, detectDebugger } = await import('./dotnet.js');
    res.json({ sdks: await dotnetSdks(), workloads: await dotnetWorkloads(), debugger: await detectDebugger() });
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/dotnet/launch-profiles', requireDevice, async (_req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { listLaunchProfiles } = await import('./dotnet.js');
    res.json(await listLaunchProfiles(root));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/dotnet/packages', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { listNuget } = await import('./dotnet.js');
    res.json(await listNuget(root, String(req.query.path || '') || undefined));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/dotnet/build', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { runDotnet, parseDiagnostics, logDotnet } = await import('./dotnet.js');
    const action = String(req.body?.action || 'build');
    if (!['build', 'rebuild', 'clean', 'restore'].includes(action)) { res.status(400).json({ error: 'Invalid action' }); return; }
    const target = String(req.body?.target || '');
    const project = String(req.body?.project || '');
    const cliAction = action === 'rebuild' ? 'build' : action;
    const args: string[] = [cliAction];
    if (target) args.push(target); else if (project) args.push(project);
    if (action === 'build' || action === 'rebuild') args.push('-v', 'minimal');
    const result = await runDotnet(root, args);
    logDotnet(action, `${target || project || '(solution)'} -> ${result.ok ? 'ok' : 'failed'} ${result.code}`, (req as any).deviceId);
    res.json({ ...result, diagnostics: parseDiagnostics(result.stdout + '\n' + result.stderr) });
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/dotnet/test', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { runDotnet, parseTestOutput, logDotnet } = await import('./dotnet.js');
    const target = String(req.body?.target || '');
    const args = ['test'];
    if (target) args.push(target);
    const result = await runDotnet(root, args);
    logDotnet('test', `${target || '(solution)'} -> ${result.ok ? 'ok' : 'failed'}`, (req as any).deviceId);
    res.json({ ...result, tests: parseTestOutput(result.stdout + '\n' + result.stderr) });
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/dotnet/run', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { startProcess } = await import('./process.js');
    const { logDotnet } = await import('./dotnet.js');
    const profile = String(req.body?.profile || '');
    const project = String(req.body?.project || '');
    const args = ['run'];
    if (project) args.push('--project', project);
    if (profile) args.push('--launch-profile', profile);
    const proc = startProcess('dotnet', args, root);
    logDotnet('run', `${profile || '(default)'} [${proc.id}]`, (req as any).deviceId);
    const { child: _drop, ...pub } = proc;
    res.json({ ok: true, process: pub, profile });
  } catch (e) { sendError(res, e, 403); }
});

app.post('/api/dotnet/package', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { runDotnet, logDotnet } = await import('./dotnet.js');
    const id = String(req.body?.id || '');
    const version = String(req.body?.version || '');
    const project = String(req.body?.project || '');
    if (!/^[A-Za-z0-9_.-]+$/.test(id)) { res.status(400).json({ error: 'Invalid package id' }); return; }
    const args = ['add'];
    if (project) args.push(project);
    args.push('package', id);
    if (version) args.push('--version', version);
    const result = await runDotnet(root, args);
    logDotnet('package.add', `${id}@${version || 'latest'} -> ${result.ok ? 'ok' : 'failed'}`, (req as any).deviceId);
    res.json(result);
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/dotnet/debug', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { detectDebugger, logDotnet } = await import('./dotnet.js');
    const dbg = await detectDebugger();
    logDotnet('debug.inspect', dbg.found ? dbg.path : 'not found', (req as any).deviceId);
    if (!dbg.found) {
      res.status(404).json({ error: 'No .NET debugger found (netcoredbg/VS). Install via: dotnet tool install -g netcoredbg', debugger: dbg });
      return;
    }
    res.json({ ok: true, debugger: dbg, note: 'Debugger located. Full DAP session (breakpoints/variables/call stack) requires the netcoredbg DAP host — see IDE_NOTES.' });
  } catch (e) { sendError(res, e, 500); }
});
/* ---------------- Multi-language toolchain (Prompt 8) ---------------- */
app.get('/api/toolchain', requireDevice, async (_req, res) => {
  try {
    const { detectToolchain, detectLanguageServers, debugAdapterProbe } = await import('./languages.js');
    const [tools, servers, adapters] = await Promise.all([
      detectToolchain(),
      detectLanguageServers().catch(() => []),
      debugAdapterProbe().catch(() => []),
    ]);
    res.json({ tools, servers, adapters });
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/languages/python-env', requireDevice, async (_req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { pythonEnv } = await import('./languages.js');
    res.json(await pythonEnv(root));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/languages/format', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { formatPython, formatJs, logLang } = await import('./languages.js');
    const file = String(req.body?.file || '');
    const language = String(req.body?.language || '');
    const isPy = language === 'python' || file.endsWith('.py');
    const result = isPy
      ? await formatPython(root, file)
      : await formatJs(root, file || undefined);
    logLang('format', `${file || '(project)'} -> ${result.ok}`, (req as any).deviceId);
    res.json(result);
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/languages/lint', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { lintPython, lintJs, logLang } = await import('./languages.js');
    const file = String(req.body?.file || '');
    const result = file.endsWith('.py')
      ? { ...(await lintPython(root, file)), tool: 'ruff check' }
      : await lintJs(root);
    logLang('lint', `${file || '(project)'} -> ${result.ok}`, (req as any).deviceId);
    res.json(result);
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/languages/test', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { runTests, logLang } = await import('./languages.js');
    const language = String(req.body?.language || 'python');
    const result = await runTests(root, language);
    logLang('test', `${language} -> ${result.ok} (${result.runner})`, (req as any).deviceId);
    res.json(result);
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/languages/venv', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { runAllowed } = await import('./process.js');
    const { logLang } = await import('./languages.js');
    const result = await runAllowed('python', ['-m', 'venv', '.venv'], root);
    logLang('venv.create', result.ok ? 'ok' : 'failed', (req as any).deviceId);
    res.json(result);
  } catch (e) { sendError(res, e, 403); }
});

app.post('/api/sql/run', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { logLang } = await import('./languages.js');
    const connStr = String(req.body?.connectionString || '');
    const sql = String(req.body?.sql || '');
    if (!connStr || !sql) { res.status(400).json({ error: 'connectionString and sql are required' }); return; }
    logLang('sql.run', `${sql.slice(0, 80)} (${sql.length} chars)`, (req as any).deviceId);
    // sqlcmd takes a connection string via -d/-S or -C; simplest safe path: -S server -d db parsed loosely.
    // We pass the whole string as the connection via environment-free args split on ';' handled by caller conventions:
    // Use sqlcmd with /C (trust cert) and the query on stdin-equivalent -Q.
    const { runAllowed } = await import('./process.js');
    void runAllowed;
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const execFileAsync = promisify(execFile);
    try {
      const r = await execFileAsync('sqlcmd', ['-Q', sql, '-s', '|', '-W', '-C'], {
        cwd: root, timeout: 60000, windowsHide: true, maxBuffer: 1024 * 1024,
        env: { ...process.env, SQLCMDCNNSTR: connStr },
      });
      const lines = (r.stdout || '').split(/\r?\n/).filter((l: string) => l.trim() !== '' && !/^-+$/.test(l.trim()));
      const header = lines[0] ? lines[0].split('|').map((s: string) => s.trim()) : [];
      const rows = lines.slice(1).map((line: string) => {
        const cells = line.split('|');
        const obj: Record<string, string> = {};
        header.forEach((h: string, i: number) => { obj[h] = (cells[i] || '').trim(); });
        return obj;
      });
      res.json({ ok: true, columns: header, rows });
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string; message?: string };
      res.json({ ok: false, columns: [], rows: [], error: (err.stdout || err.stderr || err.message || 'sqlcmd failed').slice(0, 2000) });
    }
  } catch (e) { sendError(res, e, 500); }
});
/* ---------------- Full Git operations (Prompt 9) ---------------- */
function gitDevice(req: express.Request): string | undefined {
  return (req as express.Request & { deviceId?: string }).deviceId;
}

app.post('/api/git/init', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitInit } = await import('./git.js');
    res.json(await gitInit(root, gitDevice(req)));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/git/clone', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitClone } = await import('./git.js');
    const url = String(req.body?.url || '');
    res.json(await gitClone(url, root, gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/git/branch', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitCreateBranch } = await import('./git.js');
    res.json(await gitCreateBranch(root, String(req.body?.name || ''), String(req.body?.from || '') || undefined, gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/git/switch', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitSwitchBranch } = await import('./git.js');
    res.json(await gitSwitchBranch(root, String(req.body?.name || ''), gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/git/stage', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitStage } = await import('./git.js');
    const paths = Array.isArray(req.body?.paths) ? (req.body.paths as unknown[]).map(String) : [];
    res.json(await gitStage(root, paths, gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/git/unstage', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitUnstage } = await import('./git.js');
    const paths = Array.isArray(req.body?.paths) ? (req.body.paths as unknown[]).map(String) : [];
    res.json(await gitUnstage(root, paths, gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/git/commit', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitCommit } = await import('./git.js');
    res.json(await gitCommit(root, String(req.body?.message || ''), gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/git/fetch', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitFetch } = await import('./git.js');
    res.json(await gitFetch(root, gitDevice(req)));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/git/pull', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitPull } = await import('./git.js');
    res.json(await gitPull(root, gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/git/push', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitPush } = await import('./git.js');
    res.json(await gitPush(root, gitDevice(req)));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/git/diff', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitDiff } = await import('./git.js');
    res.type('text/plain; charset=utf-8').send(await gitDiff(root, String(req.query.spec || '') || undefined));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/git/compare', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitCompareBranches } = await import('./git.js');
    res.json(await gitCompareBranches(root, String(req.query.base || 'HEAD~1'), String(req.query.head || 'HEAD')));
  } catch (e) { sendError(res, e, 400); }
});

app.get('/api/git/conflicts', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitConflicts } = await import('./git.js');
    res.json(await gitConflicts(root));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/git/resolve', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitResolveConflict } = await import('./git.js');
    res.json(await gitResolveConflict(root, String(req.body?.file || ''), req.body?.strategy === 'theirs' ? 'theirs' : 'ours', gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.get('/api/git/remotes', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitRemotes } = await import('./git.js');
    res.json(await gitRemotes(root));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/git/sync-state', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { gitSyncState, findMergeState } = await import('./git.js');
    const sync = await gitSyncState(root);
    const merge = await findMergeState(root);
    res.json({ ...sync, mergeInProgress: merge.inProgress, mergeStateFile: merge.stateFile });
  } catch (e) { sendError(res, e, 500); }
});

/* ---------------- GitHub (remote operations) ---------------- */
app.get('/api/github/status', requireDevice, async (_req, res) => {
  try {
    const { githubConfigured, ghUser } = await import('./github.js');
    if (!githubConfigured()) { res.json({ configured: false }); return; }
    try {
      const user = await ghUser();
      res.json({ configured: true, user });
    } catch (e) { res.json({ configured: true, error: e instanceof Error ? e.message : String(e) }); }
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/github/repos', requireDevice, async (_req, res) => {
  try {
    const { ghListRepos } = await import('./github.js');
    res.json(await ghListRepos(30));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/github/repos', requireDevice, async (req, res) => {
  try {
    const { ghCreateRepo } = await import('./github.js');
    res.json(await ghCreateRepo(String(req.body?.name || ''), !!req.body?.private, String(req.body?.description || ''), gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.get('/api/github/pulls', requireDevice, async (req, res) => {
  try {
    const { ghListPrs } = await import('./github.js');
    res.json(await ghListPrs(String(req.query.owner || ''), String(req.query.repo || ''), (req.query.state as 'open' | 'closed' | 'all') || 'open'));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/github/pulls', requireDevice, async (req, res) => {
  try {
    const { ghCreatePr } = await import('./github.js');
    res.json(await ghCreatePr(
      String(req.body?.owner || ''), String(req.body?.repo || ''),
      String(req.body?.title || ''), String(req.body?.head || ''), String(req.body?.base || 'main'),
      String(req.body?.body || ''), gitDevice(req),
    ));
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/github/pulls/review', requireDevice, async (req, res) => {
  try {
    const { ghReviewPr } = await import('./github.js');
    const ev = String(req.body?.event || 'COMMENT');
    const event = ev === 'APPROVE' || ev === 'REQUEST_CHANGES' ? ev : 'COMMENT';
    res.json(await ghReviewPr(String(req.body?.owner || ''), String(req.body?.repo || ''), Number(req.body?.number || 0), event as 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT', gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.get('/api/github/issues', requireDevice, async (req, res) => {
  try {
    const { ghListIssues } = await import('./github.js');
    res.json(await ghListIssues(String(req.query.owner || ''), String(req.query.repo || ''), (req.query.state as 'open' | 'closed' | 'all') || 'open'));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/github/issues', requireDevice, async (req, res) => {
  try {
    const { ghCreateIssue } = await import('./github.js');
    const labels = Array.isArray(req.body?.labels) ? (req.body.labels as unknown[]).map(String) : [];
    res.json(await ghCreateIssue(String(req.body?.owner || ''), String(req.body?.repo || ''), String(req.body?.title || ''), String(req.body?.body || ''), labels, gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.get('/api/github/labels', requireDevice, async (req, res) => {
  try {
    const { ghLabels } = await import('./github.js');
    res.json(await ghLabels(String(req.query.owner || ''), String(req.query.repo || '')));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/github/labels', requireDevice, async (req, res) => {
  try {
    const { ghCreateLabel } = await import('./github.js');
    res.json(await ghCreateLabel(String(req.body?.owner || ''), String(req.body?.repo || ''), String(req.body?.name || ''), String(req.body?.color || '43c62e'), gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.get('/api/github/commits', requireDevice, async (req, res) => {
  try {
    const { ghCommits } = await import('./github.js');
    res.json(await ghCommits(String(req.query.owner || ''), String(req.query.repo || ''), String(req.query.branch || '') || undefined, Number(req.query.limit || 10)));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/github/branches', requireDevice, async (req, res) => {
  try {
    const { ghBranches } = await import('./github.js');
    res.json(await ghBranches(String(req.query.owner || ''), String(req.query.repo || '')));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/github/actions', requireDevice, async (req, res) => {
  try {
    const { ghActions } = await import('./github.js');
    res.json(await ghActions(String(req.query.owner || ''), String(req.query.repo || '')));
  } catch (e) { sendError(res, e, 500); }
});
/* ---------------- AI assistant (Prompt 10) ---------------- */
app.get('/api/ai/status', requireDevice, async (_req, res) => {
  try {
    const { resolveAiConfig, aiConfigured } = await import('./ai.js');
    const cfg = resolveAiConfig();
    res.json({ configured: aiConfigured(cfg), provider: cfg.provider, model: cfg.model, baseUrl: cfg.baseUrl });
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/ai/ping', requireDevice, async (req, res) => {
  try {
    const { aiPing } = await import('./ai.js');
    const body = (req.body || {}) as Record<string, unknown>;
    res.json(await aiPing({
      provider: body.provider as never,
      model: typeof body.model === 'string' ? body.model : undefined,
      baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
    }));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/ai/chat', requireDevice, async (req, res) => {
  try {
    const { aiChat, resolveAiConfig, projectContext, readContextFiles, logAi } = await import('./ai.js');
    const body = (req.body || {}) as Record<string, unknown>;
    const cfg = resolveAiConfig({
      provider: body.provider as never,
      model: typeof body.model === 'string' ? body.model : undefined,
      baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
    });
    const messages = (Array.isArray(body.messages) ? body.messages : []) as { role: string; content: string }[];
    const clean = messages
      .filter((m) => m && typeof m.content === 'string' && m.content.trim())
      .slice(-12)
      .map((m) => ({ role: (['system', 'user', 'assistant'].includes(m.role) ? m.role : 'user') as 'system' | 'user' | 'assistant', content: m.content.slice(0, 12000) }));
    if (!clean.length) { res.status(400).json({ error: 'messages are required' }); return; }
    // Optional project context injection (permitted files only).
    if (state.root && body.useProjectContext !== false) {
      try {
        const ctx = await projectContext(state.root, 60);
        const rels = Array.isArray(body.contextFiles) ? (body.contextFiles as unknown[]).map(String) : [];
        const files = rels.length ? await readContextFiles(state.root, rels) : [];
        const ctxText = `\n\nProject files:\n${ctx.tree}${files.length ? '\n\nSelected file contents:\n' + files.map((f) => `--- ${f.path} ---\n${f.content}`).join('\n') : ''}`;
        clean.unshift({ role: 'system', content: 'You are assisting inside the NEXORA workspace. Prefer the project context given. Answer concisely with code fences where useful.' + ctxText.slice(0, 24000) });
      } catch { /* context best-effort */ }
    }
    const text = await aiChat(cfg, clean);
    logAi('chat', `${cfg.provider}/${cfg.model} (${clean.length} msgs)`, gitDevice(req));
    res.json({ ok: true, provider: cfg.provider, model: cfg.model, content: text });
  } catch (e) { sendError(res, e, 502); }
});

app.post('/api/ai/plan', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { aiChat, resolveAiConfig, projectContext, readContextFiles, parsePlan, AGENT_PLAN_SYSTEM, logAi } = await import('./ai.js');
    const body = (req.body || {}) as Record<string, unknown>;
    const cfg = resolveAiConfig({
      provider: body.provider as never,
      model: typeof body.model === 'string' ? body.model : undefined,
      baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
    });
    const goal = String(body.goal || '');
    if (!goal.trim()) { res.status(400).json({ error: 'goal is required' }); return; }
    const ctx = await projectContext(root, 60);
    const rels = Array.isArray(body.contextFiles) ? (body.contextFiles as unknown[]).map(String) : [];
    const files = rels.length ? await readContextFiles(root, rels) : [];
    const prompt = `Goal: ${goal}\n\nProject files:\n${ctx.tree}${files.length ? '\n\nFile contents:\n' + files.map((f) => `--- ${f.path} ---\n${f.content}`).join('\n') : ''}`;
    const text = await aiChat(cfg, [
      { role: 'system', content: AGENT_PLAN_SYSTEM },
      { role: 'user', content: prompt },
    ]);
    const plan = parsePlan(text);
    logAi('plan', `${plan.changes.length} change(s) proposed`, gitDevice(req));
    res.json({ ok: true, plan, raw: text.slice(0, 4000) });
  } catch (e) { sendError(res, e, 502); }
});

app.post('/api/ai/apply', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { applyChanges } = await import('./ai.js');
    const changes = (Array.isArray(req.body?.changes) ? req.body.changes : []) as { path: string; action: 'create' | 'edit'; content: string; summary?: string }[];
    if (!changes.length) { res.status(400).json({ error: 'No changes to apply — approve a plan first' }); return; }
    const normalized = changes.map((c) => ({ path: c.path, action: c.action, content: c.content, summary: c.summary || '' }));
    const result = await applyChanges(root, normalized, gitDevice(req));
    res.json({ ok: result.errors.length === 0, ...result });
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/ai/snapshot', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { readContextFiles } = await import('./ai.js');
    const full = await import('node:fs/promises');
    const pathsLib = await import('node:path');
    const rels = (Array.isArray(req.body?.paths) ? req.body.paths : []) as string[];
    const snapshot: { path: string; existed: boolean; content?: string }[] = [];
    for (const rel of rels) {
      try {
        const fullPath = pathsLib.join(root, rel.split('/').join(pathsLib.sep));
        const content = await full.readFile(fullPath, 'utf8').catch(() => null);
        snapshot.push(content === null ? { path: rel, existed: false } : { path: rel, existed: true, content });
      } catch { snapshot.push({ path: rel, existed: false }); }
    }
    void readContextFiles;
    res.json({ snapshot });
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/ai/rollback', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { rollbackChanges } = await import('./ai.js');
    const snapshot = (Array.isArray(req.body?.snapshot) ? req.body.snapshot : []) as { path: string; existed: boolean; content?: string }[];
    res.json({ ok: true, ...(await rollbackChanges(root, snapshot, gitDevice(req))) });
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/ai/run-approved', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { runApprovedCommand, logAi } = await import('./ai.js');
    const commandLine = String(req.body?.command || '');
    if (!commandLine.trim()) { res.status(400).json({ error: 'command is required' }); return; }
    const first = commandLine.trim().split(/\s+/)[0];
    const allowed = new Set(['npm', 'npx', 'node', 'python', 'py', 'dotnet', 'git', 'cargo', 'go']);
    if (!allowed.has(first)) { res.status(403).json({ error: `Command not in the approved allow-list: ${first}` }); return; }
    const result = await runApprovedCommand(root, commandLine);
    logAi('run', `${commandLine.slice(0, 120)} -> ${result.ok}`, gitDevice(req));
    res.json(result);
  } catch (e) { sendError(res, e, 500); }
});
/* ---------------- Database / API / Docker centre (Prompt 11) ---------------- */
app.get('/api/db/sqlite/info', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { sqliteInfo } = await import('./dbdocker.js');
    res.json(await sqliteInfo(root, String(req.query.path || 'workspace.db')));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/db/sqlite/schema', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { sqliteSchema } = await import('./dbdocker.js');
    res.json(await sqliteSchema(root, String(req.query.path || 'workspace.db'), String(req.query.table || '')));
  } catch (e) { sendError(res, e, 400); }
});

app.get('/api/db/sqlite/er', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { sqliteErDiagram } = await import('./dbdocker.js');
    res.json(await sqliteErDiagram(root, String(req.query.path || 'workspace.db')));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/db/sqlite/query', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { sqliteQuery } = await import('./dbdocker.js');
    res.json(await sqliteQuery(root, String(req.body?.path || 'workspace.db'), String(req.body?.sql || ''), !!req.body?.confirmDestructive, gitDevice(req)));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/db/pg/probe', requireDevice, async (req, res) => {
  try {
    const { pgProbe } = await import('./dbdocker.js');
    res.json(await pgProbe(String(req.query.connectionString || '')));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/db/pg/query', requireDevice, async (req, res) => {
  try {
    const { pgQuery } = await import('./dbdocker.js');
    res.json(await pgQuery(String(req.body?.connectionString || ''), String(req.body?.sql || ''), !!req.body?.confirmDestructive, gitDevice(req)));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/db/migrations', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { listMigrations } = await import('./dbdocker.js');
    res.json(await listMigrations(root, String(req.query.dir || 'migrations')));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/db/migrations/apply', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { applyMigration } = await import('./dbdocker.js');
    res.json(await applyMigration(root, String(req.body?.dir || 'migrations'), String(req.body?.name || ''), gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.get('/api/docker/status', requireDevice, async (_req, res) => {
  try {
    const { dockerStatus } = await import('./dbdocker.js');
    res.json(await dockerStatus());
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/docker/containers', requireDevice, async (_req, res) => {
  try {
    const { dockerContainers } = await import('./dbdocker.js');
    res.json(await dockerContainers());
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/docker/images', requireDevice, async (_req, res) => {
  try {
    const { dockerImages } = await import('./dbdocker.js');
    res.json(await dockerImages());
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/docker/logs', requireDevice, async (req, res) => {
  try {
    const { dockerLogs } = await import('./dbdocker.js');
    res.type('text/plain; charset=utf-8').send(await dockerLogs(String(req.query.id || ''), Number(req.query.tail || 200)));
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/docker/action', requireDevice, async (req, res) => {
  try {
    const { dockerAction } = await import('./dbdocker.js');
    res.json(await dockerAction(req.body?.action === 'stop' ? 'stop' : req.body?.action === 'restart' ? 'restart' : 'start', String(req.body?.id || ''), gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/docker/compose', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { dockerCompose } = await import('./dbdocker.js');
    const action = req.body?.action === 'down' ? 'down' : req.body?.action === 'ps' ? 'ps' : 'up';
    res.json(await dockerCompose(root, String(req.body?.file || 'docker-compose.yml'), action, gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/http/request', requireDevice, async (req, res) => {
  try {
    const { httpRequest } = await import('./dbdocker.js');
    res.json(await httpRequest(req.body as never, gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});
/* ---------------- Testing & DevOps centre (Prompt 12) ---------------- */
app.get('/api/testing/detect', requireDevice, async (_req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { detectTestTools } = await import('./testdeploy.js');
    res.json(await detectTestTools(root));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/testing/run', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { runTestsByKind } = await import('./testdeploy.js');
    const kind = String(req.body?.kind || 'unit') as 'unit' | 'integration' | 'e2e' | 'lint' | 'typecheck' | 'build' | 'audit';
    const language = String(req.body?.language || 'python');
    res.json(await runTestsByKind(kind, language, root, gitDevice(req)));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/testing/coverage', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { coverageReport } = await import('./testdeploy.js');
    res.json(await coverageReport(root, String(req.body?.language || 'python')));
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/testing/history', requireDevice, async (_req, res) => {
  try {
    const { listTestHistory } = await import('./testdeploy.js');
    res.json(listTestHistory());
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/deploy/vercel', requireDevice, async (_req, res) => {
  try {
    const { vercelStatus } = await import('./testdeploy.js');
    res.json(await vercelStatus());
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/deploy/render', requireDevice, async (_req, res) => {
  try {
    const { renderStatus } = await import('./testdeploy.js');
    res.json(await renderStatus());
  } catch (e) { sendError(res, e, 500); }
});

app.get('/api/deploy/github-actions', requireDevice, async (req, res) => {
  try {
    const { githubActionsStatus } = await import('./testdeploy.js');
    res.json(await githubActionsStatus(String(req.query.owner || ''), String(req.query.repo || '')));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/deploy/github-actions/dispatch', requireDevice, async (req, res) => {
  try {
    const { githubDispatch } = await import('./testdeploy.js');
    res.json(await githubDispatch(String(req.body?.owner || ''), String(req.body?.repo || ''), String(req.body?.workflow || ''), String(req.body?.ref || 'main'), gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.get('/api/deploy/history', requireDevice, async (_req, res) => {
  try {
    const { listDeployHistory } = await import('./testdeploy.js');
    res.json(listDeployHistory());
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/deploy/record', requireDevice, async (req, res) => {
  try {
    const { recordDeployment } = await import('./testdeploy.js');
    const environment = String(req.body?.environment || 'development');
    if (environment === 'production' && req.body?.approved !== true) {
      res.status(403).json({ error: 'Production deployments require explicit approval (approved:true after UI confirmation).' });
      return;
    }
    res.json(await recordDeployment({
      provider: String(req.body?.provider || 'local'),
      target: String(req.body?.target || ''),
      environment,
      url: String(req.body?.url || ''),
      status: String(req.body?.status || 'recorded'),
      note: String(req.body?.note || ''),
    }, gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/deploy/rollback', requireDevice, async (req, res) => {
  try {
    const { rollbackDeployment } = await import('./testdeploy.js');
    res.json(await rollbackDeployment(String(req.body?.id || ''), gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.get('/api/deploy/env-files', requireDevice, async (_req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { listEnvFiles } = await import('./testdeploy.js');
    res.json(await listEnvFiles(root));
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/deploy/env-files/set', requireDevice, async (req, res) => {
  const root = requireRoot(res);
  if (!root) return;
  try {
    const { writeEnvFile } = await import('./testdeploy.js');
    res.json(await writeEnvFile(root, String(req.body?.file || '.env.local'), String(req.body?.key || ''), String(req.body?.value || ''), gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});
/* ---------------- Backup & recovery (Prompt 14) ---------------- */
app.get('/api/backups', requireDevice, async (_req, res) => {
  try {
    const { listBackups } = await import('./backup.js');
    res.json(await listBackups());
  } catch (e) { sendError(res, e, 500); }
});

app.post('/api/backups', requireDevice, async (req, res) => {
  try {
    const { createBackup } = await import('./backup.js');
    const dbPath = String(req.body?.dbPath || '');
    const note = String(req.body?.note || '');
    res.json(await createBackup(state.root || '', dbPath, note, gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});

app.post('/api/backups/restore', requireDevice, async (req, res) => {
  try {
    const { restoreBackup } = await import('./backup.js');
    res.json(await restoreBackup(state.root || '', String(req.body?.backupId || ''), gitDevice(req)));
  } catch (e) { sendError(res, e, 400); }
});
/* ---------------- Open in real VS Code (Prompt: VS Code launcher) ---------------- */
const VSCODE_CANDIDATES = [
  'C:\\Users\\ASUS\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
  'C:\\Program Files\\Microsoft VS Code\\Code.exe',
  'C:\\Program Files (x86)\\Microsoft VS Code\\Code.exe',
];

async function findVsCode(): Promise<string | null> {
  for (const candidate of VSCODE_CANDIDATES) {
    if (!candidate) continue;
    try {
      const st = await fsp.stat(candidate);
      if (st.isFile()) return candidate;
    } catch { /* next */ }
  }
  return null;
}

app.get('/api/vscode/status', requireDevice, async (_req, res) => {
  const exe = await findVsCode();
  res.json({ installed: !!exe, codePath: exe });
});

app.post('/api/vscode/open', requireDevice, async (req, res) => {
  try {
    const exe = await findVsCode();
    if (!exe) {
      res.status(404).json({
        ok: false,
        error: 'VS Code was not found on this PC. Install it from https://code.visualstudio.com then restart the agent.',
      });
      return;
    }
    const folder = String(req.body?.folder || '').trim() || state.root || '';
    if (!folder) {
      res.status(400).json({ ok: false, error: 'No folder given. Type a folder path or open one in the agent first.' });
      return;
    }
    const target = await fsp.realpath(path.resolve(folder)).catch(() => null);
    if (!target) {
      res.status(400).json({ ok: false, error: `Folder does not exist: ${folder}` });
      return;
    }
    const st = await fsp.stat(target);
    if (!st.isDirectory()) {
      res.status(400).json({ ok: false, error: `Not a folder: ${folder}` });
      return;
    }
    const { spawn } = await import('node:child_process');
    const child = spawn(exe, ['-r', target], { detached: true, stdio: 'ignore', windowsHide: false });
    child.unref();
    audit('vscode.open', target, gitDevice(req));
    res.json({
      ok: true,
      message: `Opening "${path.basename(target)}" in Visual Studio Code…`,
      codePath: exe,
      path: target,
      reusedWindow: true,
    });
  } catch (e) { sendError(res, e, 500); }
});
/* ---------------- Gmail relay (Render -> your PC -> Gmail) ---------------- */
app.post('/api/mail/send', requireDevice, async (req, res) => {
  try {
    const { sendGmailRelay, gmailRelayConfigured } = await import('./mail.js');
    if (!gmailRelayConfigured()) {
      res.status(503).json({ ok: false, error: 'Gmail relay is not configured on the agent (set SMTP_USER/SMTP_PASS in local-agent/.env).' });
      return;
    }
    const to = String(req.body?.to || '').trim();
    const subject = String(req.body?.subject || '').slice(0, 200);
    const body = String(req.body?.body || '').slice(0, 20000);
    if (!to || !to.includes('@') || !subject || !body) {
      res.status(400).json({ ok: false, error: 'to, subject and body are required.' });
      return;
    }
    const result = await sendGmailRelay(to, subject, body, gitDevice(req));
    res.json({ ...result });
  } catch (e) { sendError(res, e, 502); }
});

app.get('/api/mail/status', requireDevice, async (_req, res) => {
  const { gmailRelayConfigured, gmailFrom } = await import('./mail.js');
  res.json({ configured: gmailRelayConfigured(), from: gmailFrom() ? 'configured' : '' });
});
app.listen(PORT, HOST, () => {
  console.log(`NEXORA Local Agent v2 listening on http://${HOST}:${PORT}`);
  if (!PAIRING_CODE && !BOOTSTRAP_TOKEN) {
    console.log('WARNING: no AGENT_PAIRING_CODE set — pairing is disabled. Copy .env.example to .env, set a code, restart.');
  }
  audit('agent.started', `listening http://${HOST}:${PORT}`);
});
