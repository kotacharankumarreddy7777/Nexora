import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { audit } from './audit.js';
import { safeResolve } from './fsx.js';

const execFileAsync = promisify(execFile);
const TEST_TIMEOUT = 300000;

function log(action: string, detail: string, device?: string): void {
  audit(`test.${action}`, detail.slice(0, 300), device);
}

export type TestRun = {
  id: string; kind: 'unit' | 'integration' | 'e2e' | 'lint' | 'typecheck' | 'build' | 'audit';
  language: string; ok: boolean; summary: string; output: string; durationMs: number; at: string;
};

const history: TestRun[] = [];
let seq = 0;

function record(run: Omit<TestRun, 'id' | 'at'>): TestRun {
  seq += 1;
  const full: TestRun = { ...run, id: `run-${Date.now()}-${seq}`, at: new Date().toISOString() };
  history.unshift(full);
  if (history.length > 50) history.splice(50);
  return full;
}

export function listTestHistory(): TestRun[] { return history; }

async function exec(cmd: string, args: string[], cwd: string, timeout = TEST_TIMEOUT): Promise<{ ok: boolean; stdout: string; stderr: string; code: number | string | null }> {
  try {
    const r = await execFileAsync(cmd, args, { cwd, timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
    return { ok: true, stdout: r.stdout, stderr: r.stderr, code: 0 };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string; code?: number | string };
    return { ok: false, stdout: err.stdout || '', stderr: err.stderr || err.message || '', code: err.code ?? null };
  }
}

async function execShim(name: string, args: string[], cwd: string, timeout = TEST_TIMEOUT) {
  // Resolve .cmd shims by full path, then run via comspec /c (proven in Prompt 8).
  let exe = name;
  try {
    const r = await execFileAsync('where.exe', [name], { timeout: 8000, windowsHide: true });
    const lines = (r.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    exe = lines.find((l) => /\.(cmd|bat)$/i.test(l)) || lines[0] || name;
  } catch { /* keep bare name */ }
  if (/\.(cmd|bat)$/i.test(exe)) {
    return exec(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', [exe, ...args].join(' ')], cwd, timeout);
  }
  return exec(exe, args, cwd, timeout);
}

export async function detectTestTools(root: string): Promise<{
  unit: string[]; integration: string[]; e2e: string[]; coverage: string[]; lint: string[]; typecheck: string[]; audit: string[];
}> {
  const out = { unit: [] as string[], integration: [] as string[], e2e: [] as string[], coverage: [] as string[], lint: [] as string[], typecheck: [] as string[], audit: [] as string[] };
  const has = async (rel: string) => { try { await fs.access(path.join(root, rel)); return true; } catch { return false; } };
  if (await has('package.json')) {
    out.unit.push('npm test (project script)');
    out.lint.push('eslint (npx)');
    out.typecheck.push('tsc (npx)');
    out.coverage.push('node --experimental-test-coverage / c8 if installed');
    out.audit.push('npm audit');
    if (await has('playwright.config.ts') || await has('playwright.config.js')) out.e2e.push('playwright (npx playwright test)');
    else if (await has('cypress.config.ts') || await has('cypress')) out.e2e.push('cypress');
  }
  const pyFiles = (await fs.readdir(root).catch(() => [])).filter((f) => f.endsWith('.py'));
  if (pyFiles.length || (await has('requirements.txt')) || (await has('pyproject.toml'))) {
    out.unit.push('pytest');
    out.lint.push('ruff check');
    out.typecheck.push('pyright/mypy if installed');
    out.coverage.push('coverage.py / pytest-cov if installed');
    out.audit.push('pip-audit if installed / pip list');
  }
  if ((await has('pom.xml')) || (await has('build.gradle'))) { out.unit.push('mvn/gradle test'); out.coverage.push('jacoco (via build)'); }
  if (await has('Cargo.toml')) { out.unit.push('cargo test'); out.coverage.push('cargo llvm-cov if installed'); }
  return out;
}

export async function runTestsByKind(kind: TestRun['kind'], language: string, root: string, device?: string): Promise<TestRun> {
  const started = Date.now();
  let result: { ok: boolean; stdout: string; stderr: string };
  let summary = '';
  if (kind === 'unit' || kind === 'integration') {
    if (language === 'python') {
      result = await exec('pytest', ['-q'], root);
      summary = (result.stdout || result.stderr).trim().split(/\r?\n/).slice(-2).join(' ');
    } else if (language === 'javascript' || language === 'typescript') {
      result = await execShim('npm', ['test', '--silent'], root);
      summary = (result.stdout || result.stderr).trim().split(/\r?\n/).slice(-3).join(' ');
    } else if (language === 'dotnet') {
      result = await exec('dotnet', ['test'], root);
      summary = (result.stdout || result.stderr).trim().split(/\r?\n/).slice(-2).join(' ');
    } else if (language === 'go') {
      result = await exec('go', ['test', './...'], root);
      summary = (result.stdout || result.stderr).trim().split(/\r?\n/).slice(-2).join(' ');
    } else if (language === 'rust') {
      result = await exec('cargo', ['test'], root);
      summary = (result.stdout || result.stderr).trim().split(/\r?\n/).slice(-2).join(' ');
    } else if (language === 'java') {
      result = await exec('mvn', ['test'], root);
      summary = (result.stdout || result.stderr).trim().split(/\r?\n/).slice(-2).join(' ');
    } else {
      result = await exec('pytest', ['-q'], root);
      summary = 'generic (pytest) run';
    }
  } else if (kind === 'e2e') {
    result = await execShim('npx', ['playwright', 'test'], root);
    summary = result.ok ? 'Playwright passed' : 'Playwright failed or not configured';
  } else if (kind === 'lint') {
    if (language === 'python') { result = await exec('ruff', ['check', '.'], root); }
    else { result = await execShim('npx', ['eslint', '.', '--ext', '.ts,.tsx,.js,.jsx'], root); }
    const count = ((result.stdout || '') + (result.stderr || '')).match(/\b(error|warning)s?\b/gi)?.length || 0;
    summary = `${count} lint finding(s)`;
  } else if (kind === 'typecheck') {
    if (language === 'python') {
      result = await exec('python', ['-m', 'mypy', '.'], root);
      if (!result.ok && /No module named mypy/.test(result.stderr + result.stdout)) {
        summary = 'mypy not installed (pip install mypy)';
      } else summary = (result.stdout || result.stderr).trim().split(/\r?\n/).slice(-1).join(' ');
    } else {
      result = await execShim('npx', ['tsc', '--noEmit'], root);
      const errs = ((result.stdout || '') + (result.stderr || '')).split(/\r?\n/).filter((l) => /error TS/i.test(l)).length;
      summary = `${errs} type error(s)`;
    }
  } else if (kind === 'build') {
    if (language === 'dotnet') { result = await exec('dotnet', ['build'], root); }
    else { result = await execShim('npm', ['run', 'build'], root); }
    summary = result.ok ? 'Build succeeded' : 'Build failed — see output';
  } else if (kind === 'audit') {
    result = await execShim('npm', ['audit', '--json'], root, 120000);
    summary = 'npm audit (see output)';
    if (!result.ok && /ENOENT|npm error/.test(result.stderr || '')) {
      try {
        const pip = await exec('python', ['-m', 'pip', 'list'], root);
        result = pip;
        summary = 'pip list (npm audit unavailable)';
      } catch { /* keep */ }
    }
  } else {
    result = { ok: false, stdout: '', stderr: `Unknown kind ${kind}` };
  }
  const run = record({
    kind, language, ok: result.ok, summary: summary.slice(0, 300),
    output: ((result.stdout || '') + '\n' + (result.stderr || '')).slice(-12000),
    durationMs: Date.now() - started,
  });
  log(kind, `${language} -> ${result.ok ? 'ok' : 'failed'}: ${run.summary}`, device);
  return run;
}

export async function coverageReport(root: string, language: string): Promise<{ ok: boolean; text: string; tool: string }> {
  if (language === 'python') {
    const r = await exec('python', ['-m', 'coverage', 'run', '-m', 'pytest', '-q'], root, 180000);
    if (/No module named coverage/.test(r.stderr + r.stdout + (r as { stderr?: string }).stderr)) {
      return { ok: false, tool: 'coverage.py', text: 'coverage.py is not installed. Install: pip install coverage pytest-cov' };
    }
    const rep = await exec('python', ['-m', 'coverage', 'report'], root, 60000);
    return { ok: rep.ok, tool: 'coverage.py', text: ((rep.stdout || '') + (rep.stderr || '')).slice(0, 6000) };
  }
  if (language === 'javascript' || language === 'typescript') {
    const r = await exec('node', ['--experimental-test-coverage', '--test'], root, 180000);
    return { ok: r.ok, tool: 'node --experimental-test-coverage', text: ((r.stdout || '') + (r.stderr || '')).slice(0, 6000) };
  }
  if (language === 'dotnet') {
    const r = await exec('dotnet', ['test', '--collect:"XPlat Code Coverage"'], root, 300000);
    return { ok: r.ok, tool: 'coverlet (XPlat)', text: ((r.stdout || '') + (r.stderr || '')).slice(0, 6000) };
  }
  return { ok: false, tool: 'none', text: `Coverage runner not configured for ${language}.` };
}

/* ---------------- Deployment providers (tokens stay in agent env) ---------------- */
export type DeployEnv = { name: 'development' | 'staging' | 'production'; url: string; status: string };
export type DeployRecord = { id: string; provider: string; target: string; environment: string; url: string; status: string; at: string; note: string };

const deployHistory: DeployRecord[] = [];

export function listDeployHistory(): DeployRecord[] { return deployHistory; }

function ghToken(): string { return (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim(); }
function vercelToken(): string { return (process.env.VERCEL_TOKEN || '').trim(); }
function renderKey(): string { return (process.env.RENDER_API_KEY || '').trim(); }

export async function githubActionsStatus(owner: string, repo: string): Promise<{ configured: boolean; runs: { id: number; name: string; status: string; conclusion: string | null; html_url: string }[]; detail: string }> {
  if (!ghToken()) return { configured: false, runs: [], detail: 'GITHUB_TOKEN not set in agent .env.' };
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/runs?per_page=10`, {
      headers: { Authorization: `Bearer ${ghToken()}`, Accept: 'application/vnd.github+json', 'User-Agent': 'nexora-local-agent' },
    });
    if (!res.ok) return { configured: true, runs: [], detail: `GitHub ${res.status}` };
    const data = (await res.json()) as { workflow_runs?: { id: number; name: string; status: string; conclusion: string | null; html_url: string }[] };
    return { configured: true, runs: data.workflow_runs || [], detail: 'ok' };
  } catch (e) {
    return { configured: true, runs: [], detail: e instanceof Error ? e.message : String(e) };
  }
}

export async function githubDispatch(owner: string, repo: string, workflow: string, ref = 'main', device?: string): Promise<{ ok: boolean; output: string }> {
  if (!ghToken()) return { ok: false, output: 'GITHUB_TOKEN not set in agent .env.' };
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ghToken()}`, Accept: 'application/vnd.github+json', 'User-Agent': 'nexora-local-agent' },
      body: JSON.stringify({ ref }),
    });
    const ok = res.status === 204;
    log('deploy.dispatch', `${owner}/${repo} ${workflow}@${ref} -> ${ok}`, device);
    return { ok, output: ok ? `Dispatched ${workflow} on ${ref}` : `GitHub ${res.status}: ${(await res.text()).slice(0, 300)}` };
  } catch (e) {
    return { ok: false, output: e instanceof Error ? e.message : String(e) };
  }
}

export async function vercelStatus(): Promise<{ configured: boolean; deployments: { id: string; url: string; state: string; createdAt: number }[]; detail: string }> {
  const t = vercelToken();
  if (!t) return { configured: false, deployments: [], detail: 'VERCEL_TOKEN not set in agent .env.' };
  try {
    const res = await fetch('https://api.vercel.com/v6/deployments?limit=10', { headers: { Authorization: `Bearer ${t}` } });
    if (!res.ok) return { configured: true, deployments: [], detail: `Vercel ${res.status}` };
    const data = (await res.json()) as { deployments?: { uid: string; url: string; state: string; createdAt: number }[] };
    return {
      configured: true,
      deployments: (data.deployments || []).map((d) => ({ id: d.uid, url: d.url, state: d.state, createdAt: d.createdAt })),
      detail: 'ok',
    };
  } catch (e) {
    return { configured: true, deployments: [], detail: e instanceof Error ? e.message : String(e) };
  }
}

export async function renderStatus(): Promise<{ configured: boolean; services: { id: string; name: string; serviceDetails?: { url?: string } }[]; detail: string }> {
  const k = renderKey();
  if (!k) return { configured: false, services: [], detail: 'RENDER_API_KEY not set in agent .env.' };
  try {
    const res = await fetch('https://api.render.com/v1/services?limit=20', { headers: { Authorization: `Bearer ${k}` } });
    if (!res.ok) return { configured: true, services: [], detail: `Render ${res.status}` };
    const data = (await res.json()) as { cursor?: string; service?: { id: string; name: string; serviceDetails?: { url?: string } } }[];
    return { configured: true, services: (data || []).map((d) => d.service).filter(Boolean) as never, detail: 'ok' };
  } catch (e) {
    return { configured: true, services: [], detail: e instanceof Error ? e.message : String(e) };
  }
}

export async function requireDeployApproval(environment: string, summary: string): Promise<{ approved: false; reason: string }> {
  // Production deploys always require an explicit confirmation token from the UI.
  if (environment === 'production') {
    return { approved: false, reason: `Production deployment "${summary}" requires approval. Pass approved:true after the user confirms in the UI.` };
  }
  return { approved: false, reason: 'Approval gate: pass approved:true to proceed.' } as never;
}

export async function recordDeployment(rec: Omit<DeployRecord, 'id' | 'at'>, device?: string): Promise<DeployRecord> {
  const full: DeployRecord = { ...rec, id: `dep-${Date.now()}`, at: new Date().toISOString() };
  deployHistory.unshift(full);
  if (deployHistory.length > 50) deployHistory.splice(50);
  log('deploy.record', `${rec.provider} -> ${rec.environment}: ${rec.status}`, device);
  return full;
}

export async function rollbackDeployment(recordId: string, device?: string): Promise<{ ok: boolean; output: string }> {
  const rec = deployHistory.find((d) => d.id === recordId);
  if (!rec) return { ok: false, output: 'Deployment record not found in this agent session.' };
  if (rec.provider === 'github-actions') {
    return { ok: false, output: 'Rollback for GitHub Actions = re-run a previous successful run (dashboard) or dispatch the workflow on the previous ref. NEXORA records the target; execute from GitHub.' };
  }
  if (rec.provider === 'vercel') {
    return { ok: false, output: `Promote a previous Vercel deployment in the Vercel dashboard (Deployments -> Promote). Target URL was ${rec.url}.` };
  }
  if (rec.provider === 'render') {
    return { ok: false, output: 'Use Render rollback (service -> Deploys -> Rollback) or redeploy the previous commit.' };
  }
  return { ok: true, output: `Local rollback noted for ${rec.id} (${rec.environment}). Re-deploy the previous artifact via Build/Run to restore.` };
}

export async function listEnvFiles(root: string): Promise<{ path: string; keys: string[] }[]> {
  const candidates = ['.env', '.env.local', '.env.development', '.env.staging', '.env.production'];
  const out: { path: string; keys: string[] }[] = [];
  for (const rel of candidates) {
    try {
      const full = await safeResolve(root, rel);
      const text = await fs.readFile(full, 'utf8');
      const keys = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && l.includes('=')).map((l) => l.split('=')[0].trim());
      out.push({ path: rel, keys });
    } catch { /* absent */ }
  }
  return out;
}

export async function writeEnvFile(root: string, rel: string, key: string, value: string, device?: string): Promise<{ ok: boolean; output: string }> {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error('Invalid env var name');
  if (!/^\.env(\..+)?$/.test(path.basename(rel))) throw new Error('Only .env* files are managed here');
  const full = await safeResolve(root, rel);
  let text = '';
  try { text = await fs.readFile(full, 'utf8'); } catch { /* new file */ }
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const idx = lines.findIndex((l) => l.trim().startsWith(key + '='));
  const entry = `${key}=${value}`;
  if (idx >= 0) lines[idx] = entry; else lines.push(entry);
  await fs.writeFile(full, lines.join('\n') + '\n', 'utf8');
  log('env.write', `${rel}:${key} (value hidden)`, device);
  return { ok: true, output: `Set ${key} in ${rel} (value hidden, length ${value.length}).` };
}
