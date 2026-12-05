import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { safeResolve } from './fsx.js';
import { audit } from './audit.js';

const execFileAsync = promisify(execFile);
const DOTNET_TIMEOUT = 240000;
const MAX_OUTPUT = 1024 * 1024;

export type DotnetResult = { ok: boolean; stdout: string; stderr: string; code: number | string | null; durationMs: number };

export async function runDotnet(cwd: string, args: string[]): Promise<DotnetResult> {
  const started = Date.now();
  try {
    const r = await execFileAsync('dotnet', args, {
      cwd, timeout: DOTNET_TIMEOUT, windowsHide: true, maxBuffer: MAX_OUTPUT,
      env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' },
    });
    return { ok: true, stdout: r.stdout, stderr: r.stderr, code: 0, durationMs: Date.now() - started };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string; code?: number | string };
    return { ok: false, stdout: err.stdout || '', stderr: err.stderr || err.message || '', code: err.code ?? null, durationMs: Date.now() - started };
  }
}

export type SolutionInfo = { name: string; path: string; projects: { name: string; path: string; guid: string }[] };
export type ProjectInfo = {
  name: string; path: string; sdk: string; targetFramework: string; outputType: string;
  nullable: string; implicitUsings: string; packages: { id: string; version: string }[];
  projectReferences: string[];
};

function parseSln(text: string, slnPath: string): SolutionInfo {
  const projects: SolutionInfo['projects'] = [];
  const re = /Project\("[^"]+"\)\s*=\s*"([^"]+)",\s*"([^"]+)",\s*"([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const [, name, rel, guid] = m;
    if (name === 'Solution Items') continue;
    projects.push({ name, path: rel.replace(/\\/g, '/'), guid });
  }
  return { name: path.basename(slnPath), path: slnPath, projects };
}

export async function inspectSolution(root: string): Promise<SolutionInfo | null> {
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  const slnEntry = entries.find((e) => e.isFile() && (e.name.toLowerCase().endsWith('.sln') || e.name.toLowerCase().endsWith('.slnx')));
  if (!slnEntry) return null;
  const sln = slnEntry.name;
  const full = path.join(root, sln);
  const text = await fs.readFile(full, 'utf8');
  if (sln.toLowerCase().endsWith('.slnx')) {
    const projects: SolutionInfo['projects'] = [];
    const re = /<Project Path="([^"]+)"/g;
    let mm: RegExpExecArray | null;
    while ((mm = re.exec(text)) !== null) {
      const rel = mm[1].replace(/\\/g, '/');
      const baseName = rel.split('/').pop() || rel;
      projects.push({ name: baseName.replace(/\.csproj$/i, ''), path: rel, guid: '' });
    }
    return { name: path.basename(sln), path: sln, projects };
  }
  return parseSln(text, sln);
}

export async function listCsproj(root: string): Promise<string[]> {
  const found: string[] = [];
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 3) return;
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (ent.name === 'bin' || ent.name === 'obj' || ent.name === 'node_modules') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) await walk(full, depth + 1);
      else if (ent.isFile() && ent.name.toLowerCase().endsWith('.csproj')) found.push(path.relative(root, full).split(path.sep).join('/'));
    }
  }
  await walk(root, 0);
  return found.sort();
}

function tag(xml: string, name: string): string {
  const m = xml.match(new RegExp(`<${name}>([^<]*)</${name}>`));
  return m ? m[1].trim() : '';
}

export async function inspectProject(root: string, relPath: string): Promise<ProjectInfo> {
  const full = await safeResolve(root, relPath);
  const xmlRaw = await fs.readFile(full, 'utf8'); const xml = xmlRaw.charCodeAt(0) === 0xFEFF ? xmlRaw.slice(1) : xmlRaw;
  const sdkMatch = xml.match(/<Project Sdk="([^"]+)"/);
  const packages: { id: string; version: string }[] = [];
  const pkgRe = /<PackageReference[^>]*Include="([^"]+)"[^>]*?(?:Version="([^"]+)")?/g;
  let pm: RegExpExecArray | null;
  while ((pm = pkgRe.exec(xml)) !== null) packages.push({ id: pm[1], version: pm[2] || '(via Directory.Packages.props)' });
  const refs: string[] = [];
  const refRe = /<ProjectReference[^>]*Include="([^"]+)"/g;
  let rm: RegExpExecArray | null;
  while ((rm = refRe.exec(xml)) !== null) refs.push(rm[1].replace(/\\/g, '/'));
  return {
    name: path.basename(relPath),
    path: relPath,
    sdk: sdkMatch ? sdkMatch[1] : '',
    targetFramework: tag(xml, 'TargetFramework') || tag(xml, 'TargetFrameworks'),
    outputType: tag(xml, 'OutputType') || 'Library',
    nullable: tag(xml, 'Nullable') || '(default)',
    implicitUsings: tag(xml, 'ImplicitUsings') || '(default)',
    packages,
    projectReferences: refs,
  };
}

export async function listNuget(root: string, projectRel?: string): Promise<{ id: string; version: string }[]> {
  const target = projectRel || (await listCsproj(root))[0];
  if (!target) return [];
  const info = await inspectProject(root, target);
  return info.packages;
}

export type LaunchProfile = { name: string; commandName: string; applicationUrl: string; launchUrl: string; environment: Record<string, string> };
export type LaunchInfo = { profiles: LaunchProfile[]; path: string | null };

export async function listLaunchProfiles(root: string): Promise<LaunchInfo> {
  // Check <project>/Properties/launchSettings.json for each csproj, then root fallbacks.
  const projects = await listCsproj(root);

  const candidates: string[] = [];
  for (const rel of projects) {
    const dir = path.dirname(path.join(root, rel));
    candidates.push(path.join(dir, 'Properties', 'launchSettings.json'));
  }
  candidates.push(path.join(root, 'Properties', 'launchSettings.json'));
  for (const full of candidates) {
    try {
      const raw = await fs.readFile(full, 'utf8');
      const json = JSON.parse(raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw) as { profiles?: Record<string, Record<string, unknown>> };
      const profiles: LaunchProfile[] = Object.entries(json.profiles || {}).map(([name, prof]) => ({
        name,
        commandName: String(prof.commandName || ''),
        applicationUrl: String(prof.applicationUrl || ''),
        launchUrl: String(prof.launchUrl || ''),
        environment: (prof.environmentVariables && typeof prof.environmentVariables === 'object')
          ? Object.fromEntries(Object.entries(prof.environmentVariables as Record<string, unknown>).map(([k, v]) => [k, String(v)]))
          : {},
      }));
      return { profiles, path: path.relative(root, full).split(path.sep).join('/') };
    } catch { /* try next */ }
  }
  return { profiles: [], path: null };
}

export type BuildDiagnostic = { severity: 'error' | 'warning'; code: string; message: string; file: string; line: number };

export function parseDiagnostics(output: string): BuildDiagnostic[] {
  const out: BuildDiagnostic[] = [];
  const re = /^(.+?)\((\d+),(\d+)\):\s*(error|warning)\s+([A-Z]+\d+)?:\s*(.+)$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(output)) !== null) {
    out.push({ file: m[1].trim(), line: Number(m[2]), severity: m[4] as 'error' | 'warning', code: m[5] || '', message: m[6].trim() });
  }
  return out;
}

export type TestCase = { name: string; status: 'Passed' | 'Failed' | 'Skipped'; duration: string };
export function parseTestOutput(output: string): TestCase[] {
  const tests: TestCase[] = [];
  const re = /^\s*(Passed|Failed|Skipped)\s+(.+?)\s+\[(\d+(?:\.\d+)?\s*(?:s|ms|sec))\]/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(output)) !== null) {
    tests.push({ status: m[1] as TestCase['status'], name: m[2].trim(), duration: m[3].trim() });
  }
  return tests;
}

export async function dotnetSdks(): Promise<{ version: string; path: string }[]> {
  try {
    const r = await execFileAsync('dotnet', ['--list-sdks'], { timeout: 15000, windowsHide: true });
    return r.stdout.split(/\r?\n/).filter(Boolean).map((line) => {
      const parts = line.trim().split(/\s+\[/);
      return { version: parts[0].trim(), path: (parts[1] || '').replace(']', '') };
    });
  } catch { return []; }
}

export async function dotnetWorkloads(): Promise<string[]> {
  try {
    const r = await execFileAsync('dotnet', ['workload', 'list'], { timeout: 20000, windowsHide: true });
    return r.stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^(android|ios|maccatalyst|maui-windows|wasm-tools|net8|net9)/i.test(l));
  } catch { return []; }
}

export async function detectDebugger(): Promise<{ name: string; found: boolean; path: string }> {
  const sdkRoot = 'C:\\Program Files\\dotnet\\sdk';
  try {
    const versions = await fs.readdir(sdkRoot).catch(() => []);
    for (const v of versions.sort().reverse()) {
      const candidate = path.join(sdkRoot, v, 'netcoredbg', 'netcoredbg.exe');
      try { await fs.access(candidate); return { name: 'netcoredbg (.NET Core Debugger)', found: true, path: candidate }; } catch { /* next */ }
    }
  } catch { /* ignore */ }
  const vs = 'C:\\Program Files\\Microsoft Visual Studio\\18\\Community\\Common7\\IDE\\devenv.exe';
  try { await fs.access(vs); return { name: 'Visual Studio 18 Community (devenv)', found: true, path: vs }; } catch { /* ignore */ }
  return { name: 'netcoredbg (.NET Core Debugger)', found: false, path: '' };
}

export function logDotnet(action: string, detail: string, device?: string): void {
  audit(`dotnet.${action}`, detail.slice(0, 200), device);
}
