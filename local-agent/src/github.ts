import { audit } from './audit.js';

const API = 'https://api.github.com';

function token(): string {
  return (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
}

export function githubConfigured(): boolean { return token().length > 0; }

async function gh<T>(path: string, init?: RequestInit): Promise<T> {
  const t = token();
  if (!t) throw new Error('GitHub token not configured. Set GITHUB_TOKEN in local-agent/.env (fine-grained token with repo access).');
  const res = await fetch(API + path, {
    ...init,
    headers: {
      Authorization: `Bearer ${t}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'md1106-local-agent',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`GitHub ${res.status}: ${body.slice(0, 400)}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export type GhUser = { login: string; name: string | null; avatar_url: string; html_url: string };
export type GhRepo = { id: number; name: string; full_name: string; private: boolean; html_url: string; description: string | null; default_branch: string; stargazers_count: number; updated_at: string };
export type GhPr = { number: number; title: string; state: string; user: { login: string } | null; head: { ref: string }; base: { ref: string }; html_url: string; created_at: string };
export type GhIssue = { number: number; title: string; state: string; user: { login: string } | null; labels: { name: string; color: string }[]; html_url: string };
export type GhCommit = { sha: string; commit: { message: string; author: { name: string } | null }; html_url: string };
export type GhBranch = { name: string; protected: boolean };
export type GhLabel = { name: string; color: string; description: string | null };
export type GhRun = { id: number; name: string; status: string; conclusion: string | null; html_url: string; created_at: string };

export async function ghUser(): Promise<GhUser> { return gh<GhUser>('/user'); }

export async function ghListRepos(perPage = 30): Promise<GhRepo[]> {
  return gh<GhRepo[]>(`/user/repos?per_page=${Math.min(perPage, 100)}&sort=updated`);
}

export async function ghCreateRepo(name: string, isPrivate: boolean, description: string, device?: string): Promise<GhRepo> {
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) throw new Error('Invalid repository name');
  const repo = await gh<GhRepo>('/user/repos', {
    method: 'POST',
    body: JSON.stringify({ name, private: isPrivate, description: description || undefined, auto_init: true }),
  });
  audit('github.repo.create', repo.full_name, device);
  return repo;
}

export async function ghListPrs(owner: string, repo: string, state: 'open' | 'closed' | 'all' = 'open'): Promise<GhPr[]> {
  return gh<GhPr[]>(`/repos/${owner}/${repo}/pulls?state=${state}&per_page=30`);
}

export async function ghCreatePr(owner: string, repo: string, title: string, head: string, base: string, body: string, device?: string): Promise<GhPr> {
  const pr = await gh<GhPr>(`/repos/${owner}/${repo}/pulls`, {
    method: 'POST',
    body: JSON.stringify({ title, head, base, body: body || undefined }),
  });
  audit('github.pr.create', `${owner}/${repo}#${pr.number}`, device);
  return pr;
}

export async function ghReviewPr(owner: string, repo: string, number: number, event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT', device?: string): Promise<unknown> {
  const r = await gh(`/repos/${owner}/${repo}/pulls/${number}/reviews`, {
    method: 'POST',
    body: JSON.stringify({ event }),
  });
  audit('github.pr.review', `${owner}/${repo}#${number} ${event}`, device);
  return r;
}

export async function ghListIssues(owner: string, repo: string, state: 'open' | 'closed' | 'all' = 'open'): Promise<GhIssue[]> {
  return gh<GhIssue[]>(`/repos/${owner}/${repo}/issues?state=${state}&per_page=30`);
}

export async function ghCreateIssue(owner: string, repo: string, title: string, body: string, labels: string[], device?: string): Promise<GhIssue> {
  const issue = await gh<GhIssue>(`/repos/${owner}/${repo}/issues`, {
    method: 'POST',
    body: JSON.stringify({ title, body: body || undefined, labels: labels.length ? labels : undefined }),
  });
  audit('github.issue.create', `${owner}/${repo}#${issue.number}`, device);
  return issue;
}

export async function ghLabels(owner: string, repo: string): Promise<GhLabel[]> {
  return gh<GhLabel[]>(`/repos/${owner}/${repo}/labels?per_page=50`);
}

export async function ghCreateLabel(owner: string, repo: string, name: string, color: string, device?: string): Promise<GhLabel> {
  const label = await gh<GhLabel>(`/repos/${owner}/${repo}/labels`, {
    method: 'POST',
    body: JSON.stringify({ name, color }),
  });
  audit('github.label.create', `${owner}/${repo}:${name}`, device);
  return label;
}

export async function ghCommits(owner: string, repo: string, branch?: string, limit = 10): Promise<GhCommit[]> {
  const q = branch ? `?sha=${encodeURIComponent(branch)}&per_page=${limit}` : `?per_page=${limit}`;
  return gh<GhCommit[]>(`/repos/${owner}/${repo}/commits${q}`);
}

export async function ghBranches(owner: string, repo: string): Promise<GhBranch[]> {
  return gh<GhBranch[]>(`/repos/${owner}/${repo}/branches?per_page=50`);
}

export async function ghActions(owner: string, repo: string): Promise<GhRun[]> {
  const data = await gh<{ workflow_runs: GhRun[] }>(`/repos/${owner}/${repo}/actions/runs?per_page=10`);
  return data.workflow_runs || [];
}
