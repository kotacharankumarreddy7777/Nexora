import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type ToolInfo = { name: string; command: string; found: boolean; version: string };

const PROBES: { name: string; command: string; args: string[] }[] = [
  { name: 'Node.js', command: 'node', args: ['--version'] },
  { name: 'npm', command: 'npm.cmd', args: ['--version'] },
  { name: 'Git', command: 'git', args: ['--version'] },
  { name: 'Python (py launcher)', command: 'py', args: ['--version'] },
  { name: 'Python', command: 'python', args: ['--version'] },
  { name: '.NET SDK', command: 'dotnet', args: ['--version'] },
  { name: 'TypeScript', command: 'npx.cmd', args: ['tsc', '--version'] },
];

const CMD_FALLBACK: Record<string,string> = { npm: 'npm.cmd', npx: 'npx.cmd' };
async function probe(command: string, args: string[]): Promise<ToolInfo> {
  const name = PROBES.find((p) => p.command === command)?.name || command;
  const exe = CMD_FALLBACK[command] || command;
  try {
    const r = await execFileAsync(exe, args, { timeout: 8000, windowsHide: true, maxBuffer: 1024 * 1024 });
    const version = (r.stdout || r.stderr || '').trim().split(/\r?\n/)[0] || 'found';
    return { name, command, found: true, version };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string };
    const out = (err.stdout || err.stderr || '').trim();
    if (out) return { name, command, found: true, version: out.split(/\r?\n/)[0] };
    return { name, command, found: false, version: '' };
  }
}

export async function detectTools(): Promise<ToolInfo[]> {
  return Promise.all(PROBES.map((p) => probe(p.command, p.args)));
}
