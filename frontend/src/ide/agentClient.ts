import { enqueue, isOnline } from '../pwa/offlineQueue';

const AGENT_BASE_KEY = 'md1106-agent-url';
const TOKEN_KEY = 'md1106-agent-token';

export type TreeNode = { name: string; path: string; type: 'file' | 'directory'; children?: TreeNode[] };
export type FileMeta = { size: number; mtimeMs: number };
export type SearchHit = { path: string; line: number; text: string; score: number };
export type WatchEvent = { path: string; change: 'created' | 'modified' | 'deleted' };
export type GitStatus = { isRepo: boolean; branch?: string; dirty?: boolean; changes: { status: string; path: string }[]; ahead?: number; behind?: number; upstream?: string; conflicts?: string[] };
export type GitLogEntry = { hash: string; message: string; author: string; date: string };
export type ToolInfo = { name: string; command: string; found: boolean; version: string };
export type SolutionInfo = { name: string; path: string; projects: { name: string; path: string; guid: string }[] };
export type ProjectInfo = { name: string; path: string; sdk: string; targetFramework: string; outputType: string; nullable: string; implicitUsings: string; packages: { id: string; version: string }[]; projectReferences: string[] };
export type LaunchProfile = { name: string; commandName: string; applicationUrl: string; launchUrl: string; environment: Record<string, string> };
export type BuildDiagnostic = { severity: 'error' | 'warning'; code: string; message: string; file: string; line: number };
export type TestCaseResult = { name: string; status: 'Passed' | 'Failed' | 'Skipped'; duration: string };
export type SdkInfo = { version: string; path: string };
export type ToolchainTool = { id: string; name: string; command: string; category: string; found: boolean; version: string; path: string; installHint: string };
export type LanguageServerInfo = { language: string; server: string; available: boolean; detail: string };
export type DebugAdapterInfo = { language: string; adapter: string; available: boolean; detail: string };
export type PythonEnvInfo = { interpreter: string; version: string; venv: string | null; pipVersion: string };
export type GitSyncState = { branch: string; ahead: number; behind: number; upstream?: string; dirty: boolean; conflicts: string[]; remotes: { name: string; url: string }[]; lastCommit?: string; mergeInProgress?: boolean; mergeStateFile?: string };
export type GhUser = { login: string; name: string | null; avatar_url: string; html_url: string };
export type GhRepo = { id: number; name: string; full_name: string; private: boolean; html_url: string; description: string | null; default_branch: string; stargazers_count: number; updated_at: string };
export type GhPr = { number: number; title: string; state: string; user: { login: string } | null; head: { ref: string }; base: { ref: string }; html_url: string; created_at: string };
export type GhIssue = { number: number; title: string; state: string; user: { login: string } | null; labels: { name: string; color: string }[]; html_url: string };
export type GhRun = { id: number; name: string; status: string; conclusion: string | null; html_url: string; created_at: string };
export type AiStatus = { configured: boolean; provider: string; model: string; baseUrl?: string };
export type AiChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
export type ProposedChange = { path: string; action: 'create' | 'edit'; content: string; summary: string };
export type AgentPlan = { summary: string; steps: string[]; changes: ProposedChange[]; testCommand?: string };
export type DbTable = { name: string; type: string };
export type DbColumn = { name: string; type: string; notnull: boolean; pk: boolean };
export type SqlResult = { ok: boolean; columns: string[]; rows: Record<string, unknown>[]; error?: string };
export type DockerStatus = { installed: boolean; daemonUp: boolean; version: string; composeVersion: string; detail: string };
export type DockerContainer = { id: string; name: string; image: string; status: string; ports: string };
export type DockerImage = { id: string; repository: string; tag: string; size: string };
export type HttpResponseData = { ok: boolean; status: number; statusText: string; headers: Record<string, string>; body: string; durationMs: number; error?: string };
export type TestRunRecord = { id: string; kind: string; language: string; ok: boolean; summary: string; output: string; durationMs: number; at: string };
export type DeployRecord = { id: string; provider: string; target: string; environment: string; url: string; status: string; at: string; note: string };
export type ProcInfo = { id: string; command: string; args: string[]; status: string; pid: number | null; output: string[] };

export class AgentError extends Error {
  status: number;
  payload?: unknown;
  constructor(status: number, message: string, payload?: unknown) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

export function getAgentUrl(): string {
  try { return localStorage.getItem(AGENT_BASE_KEY) || 'http://127.0.0.1:4317'; } catch { return 'http://127.0.0.1:4317'; }
}
export function setAgentUrl(url: string): void {
  try { localStorage.setItem(AGENT_BASE_KEY, url); } catch { /* ignore */ }
}
export function getAgentToken(): string {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}
export function setAgentToken(token: string): void {
  try { if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
}

async function request<T>(base: string, token: string, path: string, init?: RequestInit, auth = true): Promise<T> {
  let res: Response;
  try {
    res = await fetch(base.replace(/\/$/, '') + path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(auth && token ? { 'x-agent-token': token } : {}),
        ...(init?.headers || {}),
      },
    });
  } catch {
    throw new AgentError(0, 'Cannot reach the local agent. Is it running? (npm run dev in local-agent)');
  }
  if (!res.ok) {
    let payload: unknown;
    let msg = `Agent ${res.status}`;
    try {
      payload = await res.json();
      const err = (payload as { error?: string })?.error;
      if (err) msg = err;
    } catch { /* keep default */ }
    throw new AgentError(res.status, msg, payload);
  }
  return res.json() as Promise<T>;
}

async function text<T extends string>(base: string, token: string, path: string, auth = true): Promise<T> {
  const res = await fetch(base.replace(/\/$/, '') + path, {
    headers: { ...(auth && token ? { 'x-agent-token': token } : {}) },
  });
  if (!res.ok) {
    let msg = `Agent ${res.status}`;
    try { msg = ((await res.json()) as { error?: string })?.error || msg; } catch { /* ignore */ }
    throw new AgentError(res.status, msg);
  }
  return (await res.text()) as T;
}

export function createAgentClient(base: string, token: string) {
  const call = <T,>(path: string, init?: RequestInit) => request<T>(base, token, path, init, true);
  const callPublic = <T,>(path: string) => request<T>(base, token, path, undefined, false);
  return {
    health: () => callPublic<{ status: string; agent: string; version: string; root: string | null; pairedDevices: number }>('/health'),
    status: () => call<{ root: string | null; watching: boolean; processes: number; vscode?: { installed: boolean; codePath: string | null } }>('/status'),
    pair: (code: string, name: string) => request<{ ok: boolean; deviceId: string; token: string; name: string }>(base, '', '/api/pair', { method: 'POST', body: JSON.stringify({ code, name }) }, false),
    root: () => call<{ root: string | null }>('/api/root'),
    tree: () => call<TreeNode[]>('/api/tree'),
    selectFolder: (folder: string) => call<{ ok: boolean; root: string }>('/api/select-folder', { method: 'POST', body: JSON.stringify({ folder }) }),
    readFile: (path: string) => text<string>(base, token, `/api/file?path=${encodeURIComponent(path)}`),
    fileMeta: (path: string) => call<FileMeta>(`/api/file-meta?path=${encodeURIComponent(path)}`),
    writeFile: (path: string, content: string) => call<{ ok: boolean; path: string }>('/api/file', { method: 'PUT', body: JSON.stringify({ path, content }) }),
    writeFileSafe: (path: string, content: string, expectedMtimeMs: number) =>
      call<{ ok: boolean; path: string; meta: FileMeta }>('/api/file-safe', { method: 'PUT', body: JSON.stringify({ path, content, expectedMtimeMs }) }),
    createFile: (path: string, kind: 'file' | 'directory' = 'file') =>
      call<{ ok: boolean; path: string }>('/api/file/create', { method: 'POST', body: JSON.stringify({ path, kind }) }),
    rename: (from: string, to: string) => call<{ ok: boolean; path: string }>('/api/file/rename', { method: 'POST', body: JSON.stringify({ from, to }) }),
    move: (from: string, to: string) => call<{ ok: boolean; path: string }>('/api/file/move', { method: 'POST', body: JSON.stringify({ from, to }) }),
    deleteFile: (path: string) => call<{ ok: boolean; deleted: string }>(`/api/file?path=${encodeURIComponent(path)}&confirm=DELETE`, { method: 'DELETE' }),
    search: (q: string) => call<SearchHit[]>(`/api/search?q=${encodeURIComponent(q)}`),
    searchReplace: (query: string, replacement: string) =>
      call<{ replacements: number; files: string[] }>('/api/search-replace', { method: 'POST', body: JSON.stringify({ query, replacement }) }),
    watchStart: () => call<{ ok: boolean; files: number }>('/api/watch/start', { method: 'POST', body: JSON.stringify({}) }),
    watchStop: () => call<{ ok: boolean }>('/api/watch/stop', { method: 'POST', body: JSON.stringify({}) }),
    watchEvents: () => call<WatchEvent[]>('/api/watch/events'),
    command: (command: string, args: string[]) =>
      call<{ ok: boolean; stdout: string; stderr: string; code: number | string | null }>('/api/command', { method: 'POST', body: JSON.stringify({ command, args }) }),
    processes: () => call<ProcInfo[]>('/api/processes'),
    startProcess: (command: string, args: string[]) => call<{ ok: boolean; process: ProcInfo }>('/api/processes', { method: 'POST', body: JSON.stringify({ command, args }) }),
    stopProcess: (id: string) => call<{ ok: boolean }>(`/api/processes/${id}/stop`, { method: 'POST', body: JSON.stringify({}) }),
    port: (port: number) => call<{ port: number; free: boolean }>(`/api/ports/${port}`),
    devServer: (script = 'dev') => call<{ ok: boolean; process: ProcInfo }>('/api/devserver/start', { method: 'POST', body: JSON.stringify({ script }) }),
    gitStatus: () => call<GitStatus>('/api/git/status'),
    gitLog: (limit = 10) => call<GitLogEntry[]>(`/api/git/log?limit=${limit}`),
    gitBranches: () => call<{ name: string; current: boolean }[]>( '/api/git/branches'),
    gitDiffStat: () => call<{ stat: string }>('/api/git/diff-stat'),
    gitShow: (spec: string) => text<string>(base, token, `/api/git/show?spec=${encodeURIComponent(spec)}`),
    gitDiffFile: (path: string) => text<string>(base, token, `/api/git/diff-file?path=${encodeURIComponent(path)}`),
    tools: () => call<ToolInfo[]>('/api/tools'),
    devices: () => call<{ id: string; name: string; createdAt: string; lastSeenAt: string; revoked: boolean }[]>('/api/devices'),
    revokeDevice: (id: string) => call<{ ok: boolean }>(`/api/devices/${id}/revoke`, { method: 'POST', body: JSON.stringify({}) }),
    solution: () => call<{ solution: SolutionInfo | null; projects: string[] }>('/dotnet/solution'),
    projectInfo: (path?: string) => call<ProjectInfo>('/dotnet/project' + (path ? '?path=' + encodeURIComponent(path) : '')),
    sdks: () => call<{ sdks: SdkInfo[]; workloads: string[]; debugger: { name: string; found: boolean; path: string } }>('/dotnet/sdks'),
    launchProfiles: () => call<{ profiles: LaunchProfile[]; path: string | null }>('/dotnet/launch-profiles'),
    packages: (path?: string) => call<{ id: string; version: string }[]>('/dotnet/packages' + (path ? '?path=' + encodeURIComponent(path) : '')),
    dotnetBuild: (action: 'build' | 'rebuild' | 'clean' | 'restore' = 'build', target?: string, project?: string) => call<{ ok: boolean; stdout: string; stderr: string; code: number | string | null; durationMs: number; diagnostics: BuildDiagnostic[] }>('/dotnet/build', { method: 'POST', body: JSON.stringify({ action, target, project }) }),
    dotnetTest: (target?: string) => call<{ ok: boolean; stdout: string; stderr: string; code: number | string | null; durationMs: number; tests: TestCaseResult[] }>('/dotnet/test', { method: 'POST', body: JSON.stringify({ target }) }),
    dotnetRun: (profile?: string, project?: string) => call<{ ok: boolean; process: ProcInfo; profile: string }>('/dotnet/run', { method: 'POST', body: JSON.stringify({ profile, project }) }),
    addPackage: (id: string, version?: string, project?: string) => call<{ ok: boolean; stdout: string; stderr: string }>('/dotnet/package', { method: 'POST', body: JSON.stringify({ id, version, project }) }),
    debugProbe: () => call<{ ok: boolean; debugger: { name: string; found: boolean; path: string } }>('/dotnet/debug', { method: 'POST', body: JSON.stringify({}) }),
    toolchain: () => call<{ tools: ToolchainTool[]; servers: LanguageServerInfo[]; adapters: DebugAdapterInfo[] }>('/toolchain'),
    pythonEnv: () => call<PythonEnvInfo>('/languages/python-env'),
    langFormat: (file: string, language: string) => call<{ ok: boolean; stdout: string; stderr: string }>('/languages/format', { method: 'POST', body: JSON.stringify({ file, language }) }),
    langLint: (file?: string) => call<{ ok: boolean; stdout: string; stderr: string; tool: string }>('/languages/lint', { method: 'POST', body: JSON.stringify({ file }) }),
    langTest: (language: string) => call<{ ok: boolean; stdout: string; stderr: string; runner: string }>('/languages/test', { method: 'POST', body: JSON.stringify({ language }) }),
    createVenv: () => call<{ ok: boolean; stdout: string; stderr: string }>('/languages/venv', { method: 'POST', body: JSON.stringify({}) }),
    sqlRun: (connectionString: string, sql: string) => call<{ ok: boolean; columns: string[]; rows: Record<string, unknown>[]; error?: string }>('/sql/run', { method: 'POST', body: JSON.stringify({ connectionString, sql }) }),
    gitInit: () => call<{ ok: boolean; output: string }>('/git/init', { method: 'POST', body: JSON.stringify({}) }),
    gitClone: (url: string) => call<{ ok: boolean; output: string; name: string }>('/git/clone', { method: 'POST', body: JSON.stringify({ url }) }),
    gitCreateBranch: (name: string, from?: string) => call<{ ok: boolean; output: string }>('/git/branch', { method: 'POST', body: JSON.stringify({ name, from }) }),
    gitSwitch: (name: string) => call<{ ok: boolean; output: string }>('/git/switch', { method: 'POST', body: JSON.stringify({ name }) }),
    gitStage: (paths: string[]) => call<{ ok: boolean; output: string }>('/git/stage', { method: 'POST', body: JSON.stringify({ paths }) }),
    gitUnstage: (paths?: string[]) => call<{ ok: boolean; output: string }>('/git/unstage', { method: 'POST', body: JSON.stringify({ paths }) }),
    gitCommit: (message: string) => call<{ ok: boolean; output: string }>('/git/commit', { method: 'POST', body: JSON.stringify({ message }) }),
    gitFetch: () => call<{ ok: boolean; output: string }>('/git/fetch', { method: 'POST', body: JSON.stringify({}) }),
    gitPull: () => call<{ ok: boolean; output: string }>('/git/pull', { method: 'POST', body: JSON.stringify({}) }),
    gitPush: () => call<{ ok: boolean; output: string }>('/git/push', { method: 'POST', body: JSON.stringify({}) }),
    gitDiff: (spec?: string) => text<string>(base, token, '/git/diff' + (spec ? '?spec=' + encodeURIComponent(spec) : '')),
    gitCompare: (baseRef: string, headRef: string) => call<{ ahead: number; behind: number; commits: string[] }>('/git/compare?base=' + encodeURIComponent(baseRef) + '&head=' + encodeURIComponent(headRef)),
    gitConflicts: () => call<string[]>('/git/conflicts'),
    gitResolve: (file: string, strategy: 'ours' | 'theirs') => call<{ ok: boolean; output: string }>('/git/resolve', { method: 'POST', body: JSON.stringify({ file, strategy }) }),
    gitRemotes: () => call<{ name: string; url: string }[]>('/git/remotes'),
    gitSyncState: () => call<GitSyncState>('/git/sync-state'),
    ghStatus: () => call<{ configured: boolean; user?: GhUser; error?: string }>('/github/status'),
    ghRepos: () => call<GhRepo[]>('/github/repos'),
    ghCreateRepo: (name: string, isPrivate: boolean, description?: string) => call<GhRepo>('/github/repos', { method: 'POST', body: JSON.stringify({ name, private: isPrivate, description }) }),
    ghPulls: (owner: string, repo: string, state = 'open') => call<GhPr[]>('/github/pulls?owner=' + encodeURIComponent(owner) + '&repo=' + encodeURIComponent(repo) + '&state=' + state),
    ghCreatePr: (b: { owner: string; repo: string; title: string; head: string; base: string; body?: string }) => call<GhPr>('/github/pulls', { method: 'POST', body: JSON.stringify(b) }),
    ghReviewPr: (owner: string, repo: string, number: number, event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT') => call<unknown>('/github/pulls/review', { method: 'POST', body: JSON.stringify({ owner, repo, number, event }) }),
    ghIssues: (owner: string, repo: string, state = 'open') => call<GhIssue[]>('/github/issues?owner=' + encodeURIComponent(owner) + '&repo=' + encodeURIComponent(repo) + '&state=' + state),
    ghCreateIssue: (b: { owner: string; repo: string; title: string; body?: string; labels?: string[] }) => call<GhIssue>('/github/issues', { method: 'POST', body: JSON.stringify(b) }),
    ghLabels: (owner: string, repo: string) => call<{ name: string; color: string }[]>('/github/labels?owner=' + encodeURIComponent(owner) + '&repo=' + encodeURIComponent(repo)),
    ghCreateLabel: (owner: string, repo: string, name: string, color = '43c62e') => call<unknown>('/github/labels', { method: 'POST', body: JSON.stringify({ owner, repo, name, color }) }),
    ghCommits: (owner: string, repo: string, branch?: string) => call<{ sha: string; commit: { message: string } }[]>('/github/commits?owner=' + encodeURIComponent(owner) + '&repo=' + encodeURIComponent(repo) + (branch ? '&branch=' + encodeURIComponent(branch) : '')),
    ghBranches: (owner: string, repo: string) => call<{ name: string; protected: boolean }[]>('/github/branches?owner=' + encodeURIComponent(owner) + '&repo=' + encodeURIComponent(repo)),
    aiStatus: () => call<AiStatus>('/ai/status'),
    aiPing: (b?: { provider?: string; model?: string; baseUrl?: string; apiKey?: string }) => call<{ ok: boolean; provider: string; model: string; detail: string }>('/ai/ping', { method: 'POST', body: JSON.stringify(b || {}) }),
    aiChat: (messages: AiChatMessage[], opts?: { provider?: string; model?: string; baseUrl?: string; apiKey?: string; contextFiles?: string[]; useProjectContext?: boolean }) => call<{ ok: boolean; provider: string; model: string; content: string }>('/ai/chat', { method: 'POST', body: JSON.stringify({ messages, ...(opts || {}) }) }),
    aiPlan: (goal: string, contextFiles?: string[], opts?: { provider?: string; model?: string; baseUrl?: string; apiKey?: string }) => call<{ ok: boolean; plan: AgentPlan; raw: string }>('/ai/plan', { method: 'POST', body: JSON.stringify({ goal, contextFiles, ...(opts || {}) }) }),
    aiApply: (changes: ProposedChange[]) => call<{ ok: boolean; applied: string[]; errors: string[] }>('/ai/apply', { method: 'POST', body: JSON.stringify({ changes }) }),
    aiSnapshot: (paths: string[]) => call<{ snapshot: { path: string; existed: boolean; content?: string }[] }>('/ai/snapshot', { method: 'POST', body: JSON.stringify({ paths }) }),
    aiRollback: (snapshot: { path: string; existed: boolean; content?: string }[]) => call<{ ok: boolean; restored: string[] }>('/ai/rollback', { method: 'POST', body: JSON.stringify({ snapshot }) }),
    aiRunApproved: (command: string) => call<{ ok: boolean; stdout: string; stderr: string }>('/ai/run-approved', { method: 'POST', body: JSON.stringify({ command }) }),
    sqliteInfo: (path: string) => call<{ exists: boolean; sizeBytes: number; tables: DbTable[] }>('/db/sqlite/info?path=' + encodeURIComponent(path)),
    sqliteSchema: (path: string, table: string) => call<DbColumn[]>('/db/sqlite/schema?path=' + encodeURIComponent(path) + '&table=' + encodeURIComponent(table)),
    sqliteEr: (path: string) => call<{ tables: { name: string; columns: DbColumn[] }[]; relations: { fromTable: string; fromColumn: string; toTable: string; toColumn: string }[] }>('/db/sqlite/er?path=' + encodeURIComponent(path)),
    sqliteQuery: (path: string, sql: string, confirmDestructive = false) => call<SqlResult>('/db/sqlite/query', { method: 'POST', body: JSON.stringify({ path, sql, confirmDestructive }) }),
    pgProbe: () => call<{ available: boolean; detail: string; version: string }>('/db/pg/probe'),
    pgQuery: (connectionString: string, sql: string, confirmDestructive = false) => call<SqlResult>('/db/pg/query', { method: 'POST', body: JSON.stringify({ connectionString, sql, confirmDestructive }) }),
    migrations: (dir: string) => call<{ name: string; applied: boolean }[]>('/db/migrations?dir=' + encodeURIComponent(dir)),
    applyMigration: (dir: string, name: string) => call<{ ok: boolean; output: string }>('/db/migrations/apply', { method: 'POST', body: JSON.stringify({ dir, name }) }),
    dockerStatus: () => call<DockerStatus>('/docker/status'),
    dockerContainers: () => call<DockerContainer[]>('/docker/containers'),
    dockerImages: () => call<DockerImage[]>('/docker/images'),
    dockerLogs: (id: string) => text<string>(base, token, '/docker/logs?id=' + encodeURIComponent(id)),
    dockerAction: (action: 'start' | 'stop' | 'restart', id: string) => call<{ ok: boolean; output: string }>('/docker/action', { method: 'POST', body: JSON.stringify({ action, id }) }),
    dockerCompose: (file: string, action: 'up' | 'down' | 'ps') => call<{ ok: boolean; output: string }>('/docker/compose', { method: 'POST', body: JSON.stringify({ file, action }) }),
    httpRequest: (spec: { method: string; url: string; headers?: Record<string, string>; body?: string; auth?: { type: string; token?: string; username?: string; password?: string } }) => call<HttpResponseData>('/http/request', { method: 'POST', body: JSON.stringify(spec) }),
    testDetect: () => call<{ unit: string[]; integration: string[]; e2e: string[]; coverage: string[]; lint: string[]; typecheck: string[]; audit: string[] }>('/testing/detect'),
    testRun: (kind: string, language: string) => call<TestRunRecord>('/testing/run', { method: 'POST', body: JSON.stringify({ kind, language }) }),
    testCoverage: (language: string) => call<{ ok: boolean; text: string; tool: string }>('/testing/coverage', { method: 'POST', body: JSON.stringify({ language }) }),
    testHistory: () => call<TestRunRecord[]>('/testing/history'),
    vercelStatus: () => call<{ configured: boolean; deployments: { id: string; url: string; state: string }[]; detail: string }>('/deploy/vercel'),
    renderStatus: () => call<{ configured: boolean; services: { id: string; name: string }[]; detail: string }>('/deploy/render'),
    ghActions: (owner: string, repo: string) => call<{ configured: boolean; runs: { id: number; name: string; status: string; conclusion: string | null; html_url: string; created_at?: string }[]; detail: string }>('/deploy/github-actions?owner=' + encodeURIComponent(owner) + '&repo=' + encodeURIComponent(repo)),
    ghDispatch: (owner: string, repo: string, workflow: string, ref = 'main') => call<{ ok: boolean; output: string }>('/deploy/github-actions/dispatch', { method: 'POST', body: JSON.stringify({ owner, repo, workflow, ref }) }),
    deployHistory: () => call<DeployRecord[]>('/deploy/history'),
    deployRecord: (b: { provider: string; target: string; environment: string; url?: string; status?: string; note?: string; approved?: boolean }) => call<DeployRecord>('/deploy/record', { method: 'POST', body: JSON.stringify(b) }),
    deployRollback: (id: string) => call<{ ok: boolean; output: string }>('/deploy/rollback', { method: 'POST', body: JSON.stringify({ id }) }),
    envFiles: () => call<{ path: string; keys: string[] }[]>('/deploy/env-files'),
    envSet: (file: string, key: string, value: string) => call<{ ok: boolean; output: string }>('/deploy/env-files/set', { method: 'POST', body: JSON.stringify({ file, key, value }) }),
    vscodeStatus: () => call<{ installed: boolean; codePath: string | null }>('/vscode/status'),
    openInVsCode: (folder: string) => call<{ ok: boolean; message: string; codePath?: string; path?: string; reusedWindow?: boolean }>('/vscode/open', { method: 'POST', body: JSON.stringify({ folder }) }),
    openRootInVsCode: () => call<{ ok: boolean; message: string; codePath?: string; path?: string; reusedWindow?: boolean }>('/vscode/open', { method: 'POST', body: JSON.stringify({}) }),    audit: (limit = 100) => call<{ at: string; device?: string; action: string; detail: string }[]>(`/api/audit?limit=${limit}`),
  };
}

export type AgentClient = ReturnType<typeof createAgentClient>;

// Offline-safe write helper (queues task writes; agent file writes are localhost-only and fail fast with a clear message).
export function queueIfOffline(label: string, run: () => Promise<void>): Promise<void> {
  if (!isOnline()) {
    enqueue({ method: 'POST', path: '/__agent__/' + label, label });
    return Promise.reject(new Error('You are offline. Change queued for sync.'));
  }
  return run();
}
