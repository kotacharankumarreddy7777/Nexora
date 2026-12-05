import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { audit } from './audit.js';

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT = 60000;
const GIT_NETWORK_TIMEOUT = 120000;

async function git(cwd: string, args: string[], timeout = GIT_TIMEOUT) {
  const r = await execFileAsync('git', args, { cwd, timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  return r.stdout.trim();
}

async function gitAllowFail(cwd: string, args: string[], timeout = GIT_TIMEOUT): Promise<{ ok: boolean; out: string }> {
  try {
    const r = await execFileAsync('git', args, { cwd, timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
    return { ok: true, out: (r.stdout || '').trim() };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, out: ((err.stdout || '') + '\n' + (err.stderr || err.message || '')).trim() };
  }
}

function logGit(action: string, detail: string, device?: string) {
  audit(`git.${action}`, detail.slice(0, 300), device);
}

export type GitStatus = {
  branch: string;
  dirty: boolean;
  changes: { status: string; path: string }[];
  ahead: number;
  behind: number;
  upstream?: string;
  conflicts?: string[];
};

export async function gitStatus(cwd: string): Promise<GitStatus> {
  const branchOut = await git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '');
  const statusOut = await git(cwd, ['status', '--porcelain']).catch(() => '');
  const changes = statusOut
    ? statusOut.split(/\r?\n/).filter(Boolean).map((line) => ({ status: line.slice(0, 2).trim() || '?', path: line.slice(3).trim().replace(/"/g, '') }))
    : [];
  let ahead = 0, behind = 0, upstream = '';
  try {
    const up = await git(cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}']);
    upstream = up;
    const counts = await git(cwd, ['rev-list', '--left-right', '--count', '@{upstream}...HEAD']);
    const [b, a] = counts.split(/\s+/).map((n) => Number(n) || 0);
    behind = b || 0; ahead = a || 0;
  } catch { /* no upstream */ }
  let conflicts: string[] = [];
  try {
    const diff = await git(cwd, ['diff', '--name-only', '--diff-filter=U']);
    conflicts = diff ? diff.split(/\r?\n/).filter(Boolean) : [];
  } catch { /* ignore */ }
  return { branch: branchOut || '(detached)', dirty: changes.length > 0, changes, ahead, behind, upstream: upstream || undefined, conflicts };
}

export async function gitInit(cwd: string, device?: string) {
  const r = await gitAllowFail(cwd, ['init']);
  logGit('init', cwd, device);
  return { ok: r.ok, output: r.out };
}

export async function gitClone(url: string, parentDir: string, device?: string) {
  if (!/^https:\/\/[^\s"'`<>\[\]{}]+$/.test(url) || url.includes('..')) throw new Error('Only https clone URLs are allowed');
  const r = await gitAllowFail(parentDir, ['clone', '--', url], GIT_NETWORK_TIMEOUT);
  logGit('clone', url, device);
  const name = url.replace(/\/$/, '').split('/').pop()?.replace(/\.git$/, '') || 'repo';
  return { ok: r.ok, output: r.out, name };
}

export async function gitBranches(cwd: string): Promise<{ name: string; current: boolean }[]> {
  const out = await git(cwd, ['branch', '--format=%(REFNAME:short)']).catch(() => '');
  if (!out) return [];
  const current = await git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '');
  return out.split(/\r?\n/).filter(Boolean).map((name) => ({ name, current: name === current }));
}

export async function gitCreateBranch(cwd: string, name: string, from?: string, device?: string) {
  if (!/^[A-Za-z0-9._\/-]+$/.test(name) || name.includes('..')) throw new Error('Invalid branch name');
  const args = ['checkout', '-b', name];
  if (from) args.push(from);
  const r = await gitAllowFail(cwd, args);
  logGit('branch.create', name, device);
  return { ok: r.ok, output: r.out };
}

export async function gitSwitchBranch(cwd: string, name: string, device?: string) {
  if (!/^[A-Za-z0-9._\/-]+$/.test(name)) throw new Error('Invalid branch name');
  // Protect uncommitted work: refuse to switch with a dirty tree.
  const st = await git(cwd, ['status', '--porcelain']).catch(() => '');
  if (st.trim()) throw new Error('Uncommitted changes present — commit or stash before switching branches');
  const r = await gitAllowFail(cwd, ['checkout', name]);
  logGit('branch.switch', name, device);
  return { ok: r.ok, output: r.out };
}

export async function gitStage(cwd: string, paths: string[], device?: string) {
  const safe = paths.filter((p) => /^[A-Za-z0-9_.\/\\\-:]+$/.test(p));
  if (!safe.length) throw new Error('No valid paths to stage');
  const r = await gitAllowFail(cwd, ['add', '--', ...safe]);
  logGit('stage', safe.join(', '), device);
  return { ok: r.ok, output: r.out };
}

export async function gitUnstage(cwd: string, paths: string[], device?: string) {
  const safe = paths.filter((p) => /^[A-Za-z0-9_.\/\\\-:]+$/.test(p));
  const args = safe.length ? ['restore', '--staged', '--', ...safe] : ['restore', '--staged', '.'];
  const r = await gitAllowFail(cwd, args);
  logGit('unstage', safe.join(', ') || '(all)', device);
  return { ok: r.ok, output: r.out };
}

export async function gitCommit(cwd: string, message: string, device?: string) {
  const msg = message.trim();
  if (msg.length < 3) throw new Error('Commit message must be at least 3 characters');
  const r = await gitAllowFail(cwd, ['commit', '-m', msg]);
  logGit('commit', msg.slice(0, 120), device);
  return { ok: r.ok, output: r.out };
}

export async function gitFetch(cwd: string, device?: string) {
  const r = await gitAllowFail(cwd, ['fetch', '--all', '--prune'], GIT_NETWORK_TIMEOUT);
  logGit('fetch', 'all', device);
  return { ok: r.ok, output: r.out };
}

export async function gitPull(cwd: string, device?: string) {
  // Protect uncommitted work: refuse pull with a dirty tree.
  const st = await git(cwd, ['status', '--porcelain']).catch(() => '');
  if (st.trim()) throw new Error('Uncommitted changes present — commit or stash before pulling');
  const r = await gitAllowFail(cwd, ['pull', '--ff-only'], GIT_NETWORK_TIMEOUT);
  logGit('pull', 'ff-only', device);
  return { ok: r.ok, output: r.out };
}

export async function gitPush(cwd: string, device?: string) {
  const r = await gitAllowFail(cwd, ['push'], GIT_NETWORK_TIMEOUT);
  logGit('push', 'origin HEAD', device);
  return { ok: r.ok, output: r.out };
}

export async function gitLog(cwd: string, limit = 10): Promise<{ hash: string; message: string; author: string; date: string }[]> {
  const out = await git(cwd, ['log', `-${Math.min(Math.max(limit, 1), 100)}`, '--pretty=format:%h%x1f%s%x1f%an%x1f%ad', '--date=iso']).catch(() => '');
  if (!out) return [];
  return out.split(/\r?\n/).filter(Boolean).map((line) => {
    const [hash, message, author, date] = line.split('\x1f');
    return { hash: hash || '', message: message || '', author: author || '', date: date || '' };
  });
}

export async function gitDiffStat(cwd: string): Promise<string> {
  return git(cwd, ['diff', '--stat']).catch(() => '');
}

export async function gitDiff(cwd: string, spec?: string): Promise<string> {
  const args = ['diff'];
  if (spec && /^[A-Za-z0-9_./:@~^+-]+$/.test(spec)) args.push(spec);
  return git(cwd, args).catch(() => '');
}

export async function gitShow(cwd: string, spec: string): Promise<string> {
  if (!/^[A-Za-z0-9_./:@~^+-]+$/.test(spec)) throw new Error('Invalid git show spec');
  return git(cwd, ['show', spec]);
}

export async function gitDiffFile(cwd: string, relPath: string): Promise<string> {
  if (!/^[A-Za-z0-9_./\\-]+$/.test(relPath)) throw new Error('Invalid diff path');
  return git(cwd, ['diff', '--', relPath]).catch(() => '');
}

export async function gitCompareBranches(cwd: string, base: string, head: string): Promise<{ ahead: number; behind: number; commits: string[] }> {
  if (!/^[A-Za-z0-9._\/@{}~-]+$/.test(base) || !/^[A-Za-z0-9._\/@{}~-]+$/.test(head)) throw new Error('Invalid branch reference');
  const counts = await git(cwd, ['rev-list', '--left-right', '--count', `${base}...${head}`]).catch(() => '0 0');
  const [behind, ahead] = counts.split(/\s+/).map((n) => Number(n) || 0);
  const log = await git(cwd, ['log', '--oneline', `${base}..${head}`]).catch(() => '');
  return { ahead, behind, commits: log ? log.split(/\r?\n/).filter(Boolean) : [] };
}

export async function gitConflicts(cwd: string): Promise<string[]> {
  const out = await git(cwd, ['diff', '--name-only', '--diff-filter=U']).catch(() => '');
  return out ? out.split(/\r?\n/).filter(Boolean) : [];
}

export async function gitResolveConflict(cwd: string, file: string, strategy: 'ours' | 'theirs', device?: string) {
  if (strategy !== 'ours' && strategy !== 'theirs') throw new Error('strategy must be ours or theirs');
  const r = await gitAllowFail(cwd, ['checkout', `--${strategy}`, '--', file]);
  if (!r.ok) return { ok: false, output: r.out };
  const add = await gitAllowFail(cwd, ['add', '--', file]);
  logGit('conflict.resolve', `${file} (${strategy})`, device);
  return { ok: add.ok, output: add.out || r.out };
}

export async function gitRemotes(cwd: string): Promise<{ name: string; url: string }[]> {
  const out = await git(cwd, ['remote', '-v']).catch(() => '');
  if (!out) return [];
  const map = new Map<string, string>();
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/^(\S+)\s+(\S+)\s+\((fetch|push)\)/);
    if (m) map.set(m[1], m[2]);
  }
  return [...map.entries()].map(([name, url]) => ({ name, url }));
}

export async function gitSyncState(cwd: string): Promise<{
  branch: string; ahead: number; behind: number; upstream?: string;
  dirty: boolean; conflicts: string[]; remotes: { name: string; url: string }[];
  lastCommit?: string;
}> {
  const st = await gitStatus(cwd);
  const remotes = await gitRemotes(cwd);
  const last = await git(cwd, ['log', '-1', '--oneline']).catch(() => '');
  return {
    branch: st.branch, ahead: st.ahead, behind: st.behind, upstream: st.upstream,
    dirty: st.dirty, conflicts: st.conflicts || [], remotes, lastCommit: last || undefined,
  };
}

export async function isGitRepo(cwd: string): Promise<boolean> {
  try { await git(cwd, ['rev-parse', '--git-dir']); return true; } catch { return false; }
}

export async function findMergeState(cwd: string): Promise<{ inProgress: boolean; stateFile?: string }> {
  const gitDir = await git(cwd, ['rev-parse', '--git-dir']).catch(() => '');
  if (!gitDir) return { inProgress: false };
  const abs = path.isAbsolute(gitDir) ? gitDir : path.join(cwd, gitDir);
  for (const name of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REBASE_HEAD', 'MERGE_MSG']) {
    try { await fs.access(path.join(abs, name)); return { inProgress: true, stateFile: name }; } catch { /* next */ }
  }
  return { inProgress: false };
}
