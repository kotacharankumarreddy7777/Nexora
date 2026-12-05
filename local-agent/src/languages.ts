import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { audit } from './audit.js';

const execFileAsync = promisify(execFile);

export type ToolchainTool = {
  id: string; name: string; command: string; category: string;
  found: boolean; version: string; path: string; installHint: string;
};

const CMD_SHIMS: Record<string, string> = { npm: 'npm.cmd', npx: 'npx', pnpm: 'pnpm.cmd', yarn: 'yarn.cmd' };

export const TOOL_CATALOG: Omit<ToolchainTool, 'found' | 'version' | 'path'>[] = [
  { id: 'python', name: 'Python', command: 'python', category: 'Python', installHint: 'python.org or winget install Python.Python.3.12' },
  { id: 'py', name: 'Python launcher (py)', command: 'py', category: 'Python', installHint: 'Installed with Python on Windows' },
  { id: 'pip', name: 'pip', command: 'pip', category: 'Python', installHint: 'python -m ensurepip --upgrade' },
  { id: 'ruff', name: 'Ruff (format + lint)', command: 'ruff', category: 'Python', installHint: 'pip install ruff' },
  { id: 'pytest', name: 'pytest', command: 'pytest', category: 'Python', installHint: 'pip install pytest' },
  { id: 'debugpy', name: 'debugpy (debugger)', command: 'debugpy', category: 'Python', installHint: 'pip install debugpy' },
  { id: 'node', name: 'Node.js', command: 'node', category: 'JavaScript/TypeScript', installHint: 'nodejs.org' },
  { id: 'npm', name: 'npm', command: 'npm', category: 'JavaScript/TypeScript', installHint: 'Ships with Node.js' },
  { id: 'pnpm', name: 'pnpm', command: 'pnpm', category: 'JavaScript/TypeScript', installHint: 'corepack enable pnpm' },
  { id: 'yarn', name: 'Yarn', command: 'yarn', category: 'JavaScript/TypeScript', installHint: 'corepack enable yarn' },
  { id: 'tsc', name: 'TypeScript (tsc)', command: 'npx', category: 'JavaScript/TypeScript', installHint: 'npm i -g typescript (or use project-local)' },
  { id: 'eslint', name: 'ESLint', command: 'npx', category: 'JavaScript/TypeScript', installHint: 'npm i -D eslint (project-local usual)' },
  { id: 'prettier', name: 'Prettier', command: 'npx', category: 'JavaScript/TypeScript', installHint: 'npm i -D prettier (project-local usual)' },
  { id: 'dotnet', name: '.NET SDK', command: 'dotnet', category: 'C#/.NET', installHint: 'dotnet.microsoft.com/download' },
  { id: 'java', name: 'Java (JDK)', command: 'java', category: 'Java', installHint: 'Adoptium Temurin 21 or winget install EclipseAdoptium.Temurin.21.JDK' },
  { id: 'javac', name: 'javac', command: 'javac', category: 'Java', installHint: 'Install a JDK (above)' },
  { id: 'mvn', name: 'Maven', command: 'mvn', category: 'Java', installHint: 'maven.apache.org or winget install Apache.Maven' },
  { id: 'gradle', name: 'Gradle', command: 'gradle', category: 'Java', installHint: 'gradle.org (or use the Gradle wrapper)' },
  { id: 'gcc', name: 'GCC', command: 'gcc', category: 'C/C++', installHint: 'LLVM-MinGW / MinGW-w64 / MSYS2' },
  { id: 'gpp', name: 'G++', command: 'g++', category: 'C/C++', installHint: 'LLVM-MinGW / MSYS2 mingw64' },
  { id: 'clang', name: 'Clang', command: 'clang', category: 'C/C++', installHint: 'LLVM for Windows' },
  { id: 'cl', name: 'MSVC cl.exe (indicative)', command: 'cl', category: 'C/C++', installHint: 'Visual Studio C++ workload (via VsDevCmd)' },
  { id: 'go', name: 'Go', command: 'go', category: 'Go', installHint: 'go.dev/dl or winget install GoLang.Go' },
  { id: 'rustc', name: 'Rust (rustc)', command: 'rustc', category: 'Rust', installHint: 'rustup.rs' },
  { id: 'cargo', name: 'Cargo', command: 'cargo', category: 'Rust', installHint: 'rustup.rs' },
  { id: 'php', name: 'PHP', command: 'php', category: 'PHP', installHint: 'windows.php.net or winget install PHP.PHP' },
  { id: 'ruby', name: 'Ruby', command: 'ruby', category: 'Ruby', installHint: 'rubyinstaller.org' },
  { id: 'kotlin', name: 'Kotlin', command: 'kotlinc', category: 'Kotlin', installHint: 'kotlinlang.org (or via Gradle/Android Studio)' },
  { id: 'dart', name: 'Dart', command: 'dart', category: 'Dart/Flutter', installHint: 'Ships with Flutter SDK' },
  { id: 'flutter', name: 'Flutter', command: 'flutter', category: 'Dart/Flutter', installHint: 'flutter.dev' },
  { id: 'swift', name: 'Swift', command: 'swift', category: 'Swift', installHint: 'swift.org (Windows toolchain)' },
  { id: 'sqlcmd', name: 'SQL Server sqlcmd', command: 'sqlcmd', category: 'SQL', installHint: 'SQL Server Client SDK / ODBC tools' },
  { id: 'sqlite3', name: 'SQLite CLI', command: 'sqlite3', category: 'SQL', installHint: 'sqlite.org/download.html' },
  { id: 'git', name: 'Git', command: 'git', category: 'VCS', installHint: 'git-scm.com' },
];

async function probeOne(entry: (typeof TOOL_CATALOG)[number]): Promise<ToolchainTool> {
  const exe = await resolveShim(CMD_SHIMS[entry.command] || entry.command);
  const versionArgs =
    entry.id === 'tsc' ? ['tsc', '--version'] :
    entry.id === 'eslint' ? ['eslint', '--version'] :
    entry.id === 'prettier' ? ['prettier', '--version'] :
    entry.id === 'sqlcmd' ? ['-?'] :
    ['--version'];
  const timeout = entry.id === 'flutter' ? 30000 : 10000;
  try {
    const isCmd = /\.cmd$|\.bat$/i.test(exe);
    const r = isCmd
      ? await execFileAsync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', [exe, ...versionArgs].join(' ')], { timeout, windowsHide: true, maxBuffer: 1024 * 1024 })
      : await execFileAsync(exe, versionArgs, { timeout, windowsHide: true, maxBuffer: 1024 * 1024 });
    const out = (r.stdout || r.stderr || '').trim();
    const first = out.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || 'found';
    return { ...entry, found: true, version: first.slice(0, 160), path: exe };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; code?: number | string };
    const out = ((err.stdout || '') + (err.stderr || '')).trim();
    if (out && err.code !== 'ENOENT') {
      const first = out.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || 'found';
      // sqlcmd -? prints help to stdout with exit code; treat presence loosely.
      if (entry.id === 'sqlcmd' && /sqlcmd|Microsoft/i.test(out)) return { ...entry, found: true, version: first.slice(0, 160), path: exe };
      return { ...entry, found: true, version: first.slice(0, 160), path: exe };
    }
    return { ...entry, found: false, version: '', path: '' };
  }
}

export async function detectToolchain(): Promise<ToolchainTool[]> {
  // Warm the where.exe shim cache first so .cmd tools resolve by full path.
  try { await resolveShim('npm'); } catch { /* ignore */ }
  return Promise.all(TOOL_CATALOG.map(probeOne));
}

export type LanguageServerInfo = { language: string; server: string; available: boolean; detail: string };

export async function detectLanguageServers(): Promise<LanguageServerInfo[]> {
  const out: LanguageServerInfo[] = [];
  const pyProbe = TOOL_CATALOG.find((t) => t.id === 'py');
  void pyProbe;
  // Best-effort probes: pyright-langserver / pylsp on PATH.
  const candidates: [string, string, string][] = [
    ['Python', 'pyright-langserver', 'pip install pyright'],
    ['Python', 'pylsp', 'pip install python-lsp-server'],
    ['TypeScript', '(built-in Monaco TS worker)', 'Bundled in the PWA editor (client-side)'],
    ['C#', 'OmniSharp / csharp-ls', 'dotnet tool install -g csharp-ls'],
    ['HTML/CSS/JSON', '(built-in Monaco workers)', 'Bundled in the PWA editor (client-side)'],
    ['Go', 'gopls', 'go install golang.org/x/tools/gopls@latest'],
    ['Rust', 'rust-analyzer', 'rustup component add rust-analyzer'],
    ['Java', 'jdtls', 'VS Code Java extension / Eclipse JDT LS'],
  ];
  for (const [language, server, detail] of candidates) {
    if (server.startsWith('(')) { out.push({ language, server, available: true, detail }); continue; }
    try {
      await execFileAsync(server.split(' ')[0], ['--version'], { timeout: 4000, windowsHide: true });
      out.push({ language, server, available: true, detail });
    } catch {
      out.push({ language, server, available: false, detail });
    }
  }
  return out;
}

export async function debugAdapterProbe(): Promise<{ language: string; adapter: string; available: boolean; detail: string }[]> {
  const checks: { language: string; adapter: string; cmd: string; args: string[]; detail: string }[] = [
    { language: 'Python', adapter: 'debugpy', cmd: 'python', args: ['-m', 'debugpy', '--version'], detail: 'pip install debugpy' },
    { language: 'JavaScript/TypeScript', adapter: 'Node inspector (built-in)', cmd: 'node', args: ['--inspect', '--version'], detail: 'Node --inspect support' },
    { language: 'C#/.NET', adapter: 'netcoredbg / VS', cmd: 'dotnet', args: ['--version'], detail: 'See /api/dotnet/debug for the located debugger' },
  ];
  const results = [];
  for (const c of checks) {
    try {
      const r = await execFileAsync(c.cmd, c.args, { timeout: 8000, windowsHide: true });
      results.push({ language: c.language, adapter: c.adapter, available: true, detail: (r.stdout || r.stderr || '').trim().split(/\r?\n/)[0] || c.detail });
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string };
      const ok = !!(err.stdout || err.stderr);
      results.push({ language: c.language, adapter: c.adapter, available: ok, detail: ok ? c.detail : c.detail });
    }
  }
  return results;
}

export type PythonEnvInfo = { interpreter: string; version: string; venv: string | null; pipVersion: string };

export async function pythonEnv(root: string): Promise<PythonEnvInfo> {
  let version = '';
  try { const r = await execFileAsync('python', ['--version'], { timeout: 8000, windowsHide: true }); version = (r.stdout || r.stderr).trim(); } catch { /* ignore */ }
  let pipVersion = '';
  try { const r = await execFileAsync('python', ['-m', 'pip', '--version'], { cwd: root, timeout: 15000, windowsHide: true }); pipVersion = (r.stdout || '').trim().split(/\r?\n/)[0]; } catch { /* ignore */ }
  const venvScript = path.join(root, '.venv', 'Scripts', 'python.exe');
  let venv: string | null = null;
  try { await fs.access(venvScript); venv = venvScript; } catch { /* none */ }
  return { interpreter: 'python', version, venv, pipVersion };
}

export async function formatPython(root: string, fileRel: string): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  const full = path.join(root, fileRel.split('/').join(path.sep));
  try {
    const r = await execFileAsync('ruff', ['format', full], { cwd: root, timeout: 20000, windowsHide: true });
    return { ok: true, stdout: r.stdout, stderr: r.stderr };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, stdout: err.stdout || '', stderr: err.stderr || err.message || '' };
  }
}

export async function lintPython(root: string, fileRel?: string): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  const target = fileRel ? path.join(root, fileRel.split('/').join(path.sep)) : root;
  try {
    const r = await execFileAsync('ruff', ['check', target], { cwd: root, timeout: 30000, windowsHide: true, maxBuffer: 1024 * 1024 });
    return { ok: true, stdout: r.stdout, stderr: r.stderr };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string; code?: number };
    // ruff exits 1 when findings exist — still a successful lint run.
    return { ok: err.code === 1 ? true : false, stdout: err.stdout || '', stderr: err.stderr || err.message || '' };
  }
}



const NPX_EXE = 'npx.cmd';
const NPM_EXE = 'npm.cmd';
let _resolvedShims: Map<string, string> | null = null;
async function resolveShim(name: string): Promise<string> {
  if (!_resolvedShims) {
    _resolvedShims = new Map();
    try {
      const { execFile } = await import('node:child_process');
      const { promisify } = await import('node:util');
      const exec = promisify(execFile);
      for (const base of ['npm', 'npx', 'pnpm', 'yarn', 'dart', 'flutter']) {
        try {
          const r = await exec('where.exe', [base], { timeout: 8000, windowsHide: true });
          const lines = (r.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
          const cmd = lines.find((l) => /\.(cmd|bat)$/i.test(l)) || lines[0];
          if (cmd) _resolvedShims.set(base, cmd);
        } catch { /* not installed */ }
      }
    } catch { /* ignore */ }
  }
  const base = name.replace(/\.(cmd|bat)$/i, '');
  const hit = _resolvedShims.get(base);
  if (hit) return hit;
  const fallbacks: Record<string, string> = {
    npm: 'C:\\nvm4w\\nodejs\\npm.cmd',
    npx: 'C:\\nvm4w\\nodejs\\npx.cmd',
    dart: 'C:\\flutter_windows_3.44.8-stable\\flutter\\bin\\dart.bat',
    flutter: 'C:\\flutter_windows_3.44.8-stable\\flutter\\bin\\flutter.bat',
  };
  return fallbacks[base] || name;
}
async function execShim(name: string, args: string[], cwd: string, timeout = 120000) {
  const exe = await resolveShim(name);
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const exec = promisify(execFile);
  const isCmd = /\.cmd$/i.test(exe);
  if (isCmd) {
    const comspec = process.env.ComSpec || 'cmd.exe';
    return exec(comspec, ['/d', '/s', '/c', [exe, ...args].join(' ')], { cwd, timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  }
  return exec(exe, args, { cwd, timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
}
export async function lintJs(root: string): Promise<{ ok: boolean; stdout: string; stderr: string; tool: string }> {
  // Prefer project-local eslint via npx; fall back to a clear message.
  try {
    const r = await execShim(NPX_EXE, ['eslint', '.', '--ext', '.ts,.tsx,.js,.jsx', '--max-warnings', '0'], root, 120000);
    return { ok: true, stdout: r.stdout, stderr: r.stderr, tool: 'eslint (npx)' };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string; code?: number };
    if (err.code === 1) return { ok: true, stdout: err.stdout || '', stderr: err.stderr || '', tool: 'eslint (npx)' };
    return { ok: false, stdout: err.stdout || '', stderr: err.stderr || err.message || 'ESLint not available — install it in the project (npm i -D eslint).', tool: 'eslint (npx)' };
  }
}

export async function formatJs(root: string, fileRel?: string): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  const args = ['prettier', '--write', fileRel || '.'];
  try {
    const r = await execShim(NPX_EXE, args, root, 120000);
    return { ok: true, stdout: r.stdout, stderr: r.stderr };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, stdout: err.stdout || '', stderr: err.stderr || err.message || 'Prettier not available — install it in the project (npm i -D prettier).' };
  }
}

export async function runTests(root: string, language: string): Promise<{ ok: boolean; stdout: string; stderr: string; runner: string }> {
  const runners: Record<string, { cmd: string; args: string[]; runner: string }> = {
    python: { cmd: 'pytest', args: ['-q'], runner: 'pytest' },
    javascript: { cmd: 'npm', args: ['test', '--silent'], runner: 'npm test' },
    typescript: { cmd: 'npm', args: ['test', '--silent'], runner: 'npm test' },
    go: { cmd: 'go', args: ['test', './...'], runner: 'go test' },
    rust: { cmd: 'cargo', args: ['test'], runner: 'cargo test' },
    java: { cmd: 'mvn', args: ['test'], runner: 'mvn test' },
    dotnet: { cmd: 'dotnet', args: ['test'], runner: 'dotnet test' },
    dart: { cmd: 'dart', args: ['test'], runner: 'dart test' },
  };
  const spec = runners[language] || runners.python;
  try {
    const r = await execShim(spec.cmd === 'npm' ? NPM_EXE : spec.cmd, spec.args, root, 300000);
    return { ok: true, stdout: r.stdout, stderr: r.stderr, runner: spec.runner };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string; code?: number };
    return { ok: false, stdout: err.stdout || '', stderr: err.stderr || err.message || '', runner: spec.runner };
  }
}

export function logLang(action: string, detail: string, device?: string): void {
  audit(`lang.${action}`, detail.slice(0, 200), device);
}

export function spawnTool(command: string, args: string[], cwd: string) {
  return spawn(command, args, { cwd, windowsHide: true, shell: false });
}
