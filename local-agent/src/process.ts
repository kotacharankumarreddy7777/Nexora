import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import net from 'node:net';

const execFileAsync = promisify(execFile);

export const ALLOWED_COMMANDS = new Set([
  'git', 'npm', 'npx', 'node', 'python', 'py', 'dotnet', 'tsc', 'vite', 'tsx', 'docker', 'sqlite3', 'psql', 'sqlcmd', 'gcc', 'g++', 'clang', 'clang++', 'dart', 'flutter', 'go', 'cargo', 'rustc', 'mvn', 'gradle', 'java', 'javac',
]);
const DANGEROUS_ARG = /(^|\s)(-e|-c|--eval|--exec|evaluate|powershell|cmd\.exe|rundll32|reg\.exe|schtasks|bitsadmin|certutil)/i;
const ARGS_LIMIT = 30;
const ARG_LEN = 300;
const TIMEOUT_MS = 30000;

export type RunResult = { ok: boolean; stdout: string; stderr: string; code: number | string | null };

export async function runAllowed(command: string, args: string[], cwd: string): Promise<RunResult> {
  if (!ALLOWED_COMMANDS.has(command)) throw new Error(`Command not allowed: ${command}`);
  if (args.length > ARGS_LIMIT || args.some((a) => a.length > ARG_LEN)) throw new Error('Invalid arguments');
  if (args.some((a) => DANGEROUS_ARG.test(a))) throw new Error('Dangerous arguments are blocked');
  try {
    const r = await execFileAsync(command, args, { cwd, timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 1024 * 1024 });
    return { ok: true, stdout: r.stdout, stderr: r.stderr, code: 0 };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string; code?: number | string };
    return { ok: false, stdout: err.stdout || '', stderr: err.stderr || err.message || '', code: err.code ?? null };
  }
}

export type ManagedProcess = {
  id: string;
  command: string;
  args: string[];
  cwd: string;
  pid: number | null;
  startedAt: string;
  status: 'running' | 'exited';
  exitCode: number | null;
  output: string[];
  child: ChildProcess | null;
};

const processes = new Map<string, ManagedProcess>();
let seq = 0;

export function startProcess(command: string, args: string[], cwd: string): ManagedProcess {
  if (!ALLOWED_COMMANDS.has(command)) throw new Error(`Command not allowed: ${command}`);
  if (args.length > ARGS_LIMIT || args.some((a) => a.length > ARG_LEN)) throw new Error('Invalid arguments');
  if (args.some((a) => DANGEROUS_ARG.test(a))) throw new Error('Dangerous arguments are blocked');
  seq += 1;
  const id = `proc-${Date.now()}-${seq}`;
  const child = spawn(command, args, { cwd, windowsHide: true, shell: false });
  const proc: ManagedProcess = {
    id, command, args, cwd, pid: child.pid ?? null,
    startedAt: new Date().toISOString(), status: 'running', exitCode: null,
    output: [], child,
  };
  const push = (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line.trim()) proc.output.push(line);
    }
    if (proc.output.length > 200) proc.output.splice(0, proc.output.length - 200);
  };
  child.stdout?.on('data', push);
  child.stderr?.on('data', push);
  child.on('error', (e) => { proc.status = 'exited'; proc.output.push(`[spawn error] ${e.message}`); });
  child.on('close', (code) => { proc.status = 'exited'; proc.exitCode = code; });
  processes.set(id, proc);
  return proc;
}

export function listProcesses() {
  return [...processes.values()].map(({ child: _c, ...rest }) => rest);
}

export function getProcess(id: string): ManagedProcess | undefined { return processes.get(id); }

export function stopProcess(id: string): boolean {
  const proc = processes.get(id);
  if (!proc || proc.status !== 'running' || !proc.child) return false;
  try { proc.child.kill(); } catch { /* already gone */ }
  return true;
}

export function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(true));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(false)));
  });
}

export async function portStatus(port: number): Promise<{ port: number; free: boolean }> {
  return { port, free: await isPortFree(port) };
}
