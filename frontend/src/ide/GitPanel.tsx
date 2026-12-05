import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownToLine, ArrowUpFromLine, Check, ChevronDown, Download, GitBranch, GitCommit,
  GitPullRequest, Loader2, Plus, RefreshCw, ShieldCheck, Upload,
} from 'lucide-react';
import type { AgentClient, GitStatus, GitSyncState, GhUser, GhRepo, GhPr, GhIssue, GhRun } from './agentClient';
import { toastText } from '../components/ui';
import type { Notify } from '../pages/types';

function splitRepo(full: string): { owner: string; repo: string } {
  const [owner, repo] = full.split('/');
  return { owner: owner || '', repo: repo || '' };
}

export function GitPanel({ client, notify, onOpenDiff }: {
  client: AgentClient;
  notify: Notify;
  onOpenDiff: (path: string) => void;
}) {
  const [status, setStatus] = useState<GitStatus | null>(null);
  const [sync, setSync] = useState<GitSyncState | null>(null);
  const [branches, setBranches] = useState<{ name: string; current: boolean }[]>([]);
  const [log, setLog] = useState<{ hash: string; message: string; author: string; date: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [commitMsg, setCommitMsg] = useState('');
  const [newBranch, setNewBranch] = useState('');
  const [cloneUrl, setCloneUrl] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [output, setOutput] = useState('');
  const [ghConfigured, setGhConfigured] = useState<boolean | null>(null);
  const [ghUser, setGhUser] = useState<GhUser | null>(null);
  const [repos, setRepos] = useState<GhRepo[]>([]);
  const [activeRepo, setActiveRepo] = useState('');
  const [prs, setPrs] = useState<GhPr[]>([]);
  const [issues, setIssues] = useState<GhIssue[]>([]);
  const [runs, setRuns] = useState<{ id: number; name: string; status: string; conclusion: string | null; created_at?: string }[]>([]);
  const [ghBusy, setGhBusy] = useState('');
  const [newRepoName, setNewRepoName] = useState('');
  const [prTitle, setPrTitle] = useState('');
  const [issueTitle, setIssueTitle] = useState('');

  const append = (s: string) => setOutput((o) => (o ? o + '\n' + s : s));

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [st, sy, br, lg] = await Promise.all([
        client.gitStatus().catch(() => null),
        client.gitSyncState().catch(() => null),
        client.gitBranches().catch(() => []),
        client.gitLog(8).catch(() => []),
      ]);
      setStatus(st as GitStatus | null);
      setSync(sy);
      setBranches(Array.isArray(br) ? br : []);
      setLog(Array.isArray(lg) ? lg : []);
    } catch (e) { notify(toastText(e)); } finally { setLoading(false); }
  }, [client, notify]);

  const refreshGh = useCallback(async () => {
    try {
      const st = await client.ghStatus();
      setGhConfigured(st.configured);
      setGhUser(st.user || null);
      if (st.configured) {
        const list = await client.ghRepos().catch(() => []);
        setRepos(Array.isArray(list) ? list : []);
        if (!activeRepo && list && list[0]) setActiveRepo(list[0].full_name);
      }
    } catch { setGhConfigured(false); }
  }, [client, activeRepo]);

  useEffect(() => { void refresh(); void refreshGh(); }, [refresh, refreshGh]);

  useEffect(() => {
    if (!activeRepo || !ghConfigured) return;
    const { owner, repo } = splitRepo(activeRepo);
    void (async () => {
      try {
        const [p, i, r] = await Promise.all([
          client.ghPulls(owner, repo).catch(() => []),
          client.ghIssues(owner, repo).catch(() => []),
          client.ghActions(owner, repo).then((r) => r.runs).catch(() => []),
        ]);
        setPrs(Array.isArray(p) ? p : []);
        setIssues(Array.isArray(i) ? i : []);
        setRuns(Array.isArray(r) ? r : []);
      } catch { /* keep previous */ }
    })();
  }, [client, activeRepo, ghConfigured]);

  const act = async (label: string, fn: () => Promise<{ ok: boolean; output: string }>) => {
    setBusy(label);
    try {
      const r = await fn();
      append(`[${label}] ${r.output || (r.ok ? 'done' : 'failed')}`);
      notify(r.ok ? `${label} done.` : `${label} failed — see output.`);
      await refresh();
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const toggleSelect = (path: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(path)) next.delete(path); else next.add(path);
    return next;
  });

  const ghAct = async (label: string, fn: () => Promise<unknown>) => {
    setGhBusy(label);
    try {
      await fn();
      notify(`${label} done.`);
      await refreshGh();
      if (activeRepo) {
        const { owner, repo } = splitRepo(activeRepo);
        const [p, i] = await Promise.all([client.ghPulls(owner, repo).catch(() => []), client.ghIssues(owner, repo).catch(() => [])]);
        setPrs(Array.isArray(p) ? p : []); setIssues(Array.isArray(i) ? i : []);
      }
    } catch (e) { notify(toastText(e)); } finally { setGhBusy(''); }
  };

  const isRepo = !!status && (status as unknown as { isRepo?: boolean }).isRepo !== false && (sync?.lastCommit !== undefined || (status?.changes || []).length >= 0);
  const conflicts = status?.conflicts || sync?.conflicts || [];
  const dirty = status?.dirty ?? sync?.dirty ?? false;

  return (
    <div className="ide-side-body">
      <div className="ide-side-title">SOURCE CONTROL <GitBranch size={14} /></div>
      {loading ? <p className="muted" style={{ fontSize: 10 }}>Checking repository…</p> : (
        <>
          <div className="git-sync-card">
            <div className="sol-row"><span>Branch</span><b>{sync?.branch || status?.branch || '—'}</b></div>
            <div className="sol-row"><span>Upstream</span><b>{sync?.upstream || 'none'}</b></div>
            <div className="sol-row"><span>Ahead / Behind</span><b>{sync?.ahead ?? 0} / {sync?.behind ?? 0}</b></div>
            <div className="sol-row"><span>Working tree</span><b>{dirty ? 'Uncommitted changes' : 'Clean'}</b></div>
            <div className="sol-row"><span>Last commit</span><b>{sync?.lastCommit || '—'}</b></div>
            {sync?.remotes?.length ? sync.remotes.map((r) => (
              <div key={r.name} className="sol-row"><span>Remote {r.name}</span><b style={{ wordBreak: 'break-all' }}>{r.url}</b></div>
            )) : <div className="sol-row"><span>Remotes</span><b>none</b></div>}
            {sync?.mergeInProgress && <p className="sol-status warn">Merge in progress ({sync.mergeStateFile}) — resolve conflicts to finish.</p>}
          </div>

          {!status ? (
            <div>
              <p className="muted" style={{ fontSize: 10 }}>Not a Git repository (or no folder open).</p>
              <div className="sol-actions">
                <button className="btn primary small" onClick={() => void act('init', () => client.gitInit())} disabled={busy !== ''}>Initialize repository</button>
              </div>
              <div className="form-inline" style={{ marginTop: 8 }}>
                <input value={cloneUrl} onChange={(e) => setCloneUrl(e.target.value)} placeholder="https://github.com/owner/repo.git" aria-label="Clone URL" />
                <button className="btn secondary small" onClick={() => cloneUrl.trim() && void act('clone', () => client.gitClone(cloneUrl.trim()))} disabled={busy !== '' || !cloneUrl.trim()}><Download size={13} /> Clone</button>
              </div>
            </div>
          ) : (
            <>
              <h5>Changes ({(status.changes || []).length})</h5>
              {(status.changes || []).length === 0 ? <p className="muted" style={{ fontSize: 10 }}>Working tree clean.</p> : (
                <div className="git-changes">
                  {(status.changes || []).map((c) => (
                    <div key={c.path} className="git-change-row">
                      <label className="check-row" style={{ flex: 1 }}>
                        <input type="checkbox" checked={selected.has(c.path)} onChange={() => toggleSelect(c.path)} />
                        <span className="git-code">{c.status}</span><span>{c.path}</span>
                      </label>
                      <button className="btn secondary small" onClick={() => onOpenDiff(c.path)}>Diff</button>
                    </div>
                  ))}
                </div>
              )}
              <div className="sol-actions">
                <button className="btn secondary small" onClick={() => selected.size && void act('stage', () => client.gitStage([...selected]))} disabled={!selected.size || busy !== ''}>Stage selected</button>
                <button className="btn secondary small" onClick={() => void act('stage-all', () => client.gitStage((status.changes || []).map((c) => c.path)))} disabled={!(status.changes || []).length || busy !== ''}>Stage all</button>
                <button className="btn secondary small" onClick={() => void act('unstage', () => client.gitUnstage([...selected]))} disabled={busy !== ''}>Unstage</button>
              </div>
              <div className="form-inline">
                <input value={commitMsg} onChange={(e) => setCommitMsg(e.target.value)} placeholder="Commit message…" aria-label="Commit message" />
                <button className="btn primary small" onClick={() => { if (commitMsg.trim().length >= 3) { void act('commit', () => client.gitCommit(commitMsg)); setCommitMsg(''); } }} disabled={busy !== '' || commitMsg.trim().length < 3}><GitCommit size={13} /> Commit</button>
              </div>

              {conflicts.length > 0 && (
                <div className="conflict-box">
                  <b>Merge conflicts ({conflicts.length})</b>
                  {conflicts.map((f: string) => (
                    <div key={f} className="conflict-row">
                      <span>{f}</span>
                      <span className="row-actions">
                        <button className="btn secondary small" onClick={() => void act('resolve-ours', () => client.gitResolve(f, 'ours'))}>Keep mine</button>
                        <button className="btn secondary small" onClick={() => void act('resolve-theirs', () => client.gitResolve(f, 'theirs'))}>Use theirs</button>
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <h5>Branches</h5>
              <div className="git-changes">
                {branches.map((b) => (
                  <div key={b.name} className="git-change-row">
                    <span>{b.current ? '●' : '○'} {b.name}</span>
                    {!b.current && <button className="btn secondary small" onClick={() => void act('switch', () => client.gitSwitch(b.name))} disabled={busy !== '' || dirty}>Switch</button>}
                  </div>
                ))}
              </div>
              {dirty && <p className="muted" style={{ fontSize: 9 }}>Switching/pulling is blocked while the tree is dirty — commit or stash first (your work is protected).</p>}
              <div className="form-inline">
                <input value={newBranch} onChange={(e) => setNewBranch(e.target.value)} placeholder="New branch name…" aria-label="New branch name" />
                <button className="btn secondary small" onClick={() => { if (newBranch.trim()) { void act('branch', () => client.gitCreateBranch(newBranch.trim())); setNewBranch(''); } }} disabled={busy !== '' || !newBranch.trim()}><Plus size={13} /> Branch</button>
              </div>

              <h5>Synchronize</h5>
              <div className="sol-actions">
                <button className="btn secondary small" onClick={() => void act('fetch', () => client.gitFetch())} disabled={busy !== ''}><RefreshCw size={13} /> Fetch</button>
                <button className="btn secondary small" onClick={() => { if (window.confirm('Pull (fast-forward only)? Dirty work is protected — pull is refused when the tree is dirty.')) void act('pull', () => client.gitPull()); }} disabled={busy !== ''}><ArrowDownToLine size={13} /> Pull</button>
                <button className="btn primary small" onClick={() => void act('push', () => client.gitPush())} disabled={busy !== ''}><ArrowUpFromLine size={13} /> Push</button>
              </div>

              <h5>History</h5>
              {log.map((l) => (
                <div key={l.hash} className="git-commit"><code>{l.hash}</code><span>{l.message}</span><small>{l.author}</small></div>
              ))}
              {log.length === 0 && <p className="muted" style={{ fontSize: 10 }}>No commits yet.</p>}
            </>
          )}

          <h5>GitHub</h5>
          {ghConfigured === null ? <p className="muted" style={{ fontSize: 10 }}>Checking GitHub connection…</p>
            : !ghConfigured ? (
              <div className="gh-empty">
                <p className="muted" style={{ fontSize: 10 }}>
                  <ShieldCheck size={13} /> Not connected. Add a fine-grained <b>GITHUB_TOKEN</b> to <code>local-agent/.env</code> and restart the agent.
                  The token is used only by the agent on this PC — it is never sent to the browser.
                </p>
              </div>
            ) : (
              <>
                <p className="sol-status">Signed in as <b>{ghUser?.login}</b></p>
                <div className="form-inline" style={{ marginBottom: 8 }}>
                  <select value={activeRepo} onChange={(e) => setActiveRepo(e.target.value)} aria-label="GitHub repository" style={{ flex: 1 }}>
                    {repos.map((r) => <option key={r.id} value={r.full_name}>{r.full_name}{r.private ? ' (private)' : ''}</option>)}
                  </select>
                  <button className="btn secondary small" onClick={() => void refreshGh()} disabled={ghBusy !== ''}><RefreshCw size={12} /></button>
                </div>
                <div className="form-inline" style={{ marginBottom: 8 }}>
                  <input value={newRepoName} onChange={(e) => setNewRepoName(e.target.value)} placeholder="New repo name" aria-label="New repository name" />
                  <button className="btn secondary small" onClick={() => newRepoName.trim() && void ghAct('create-repo', () => client.ghCreateRepo(newRepoName.trim(), false))} disabled={ghBusy !== '' || !newRepoName.trim()}><Plus size={12} /> Create repo</button>
                </div>
                <div className="form-inline" style={{ marginBottom: 8 }}>
                  <input value={prTitle} onChange={(e) => setPrTitle(e.target.value)} placeholder="PR title (head → default branch)" aria-label="Pull request title" />
                  <button className="btn secondary small" onClick={() => {
                    if (!prTitle.trim() || !activeRepo) return;
                    const { owner, repo } = splitRepo(activeRepo);
                    const head = branches.find((b) => b.current)?.name || '';
                    void ghAct('create-pr', () => client.ghCreatePr({ owner, repo, title: prTitle.trim(), head, base: 'main' }));
                    setPrTitle('');
                  }} disabled={ghBusy !== '' || !prTitle.trim()}><GitPullRequest size={12} /> Open PR</button>
                </div>
                <div className="form-inline" style={{ marginBottom: 8 }}>
                  <input value={issueTitle} onChange={(e) => setIssueTitle(e.target.value)} placeholder="New issue title" aria-label="Issue title" />
                  <button className="btn secondary small" onClick={() => {
                    if (!issueTitle.trim() || !activeRepo) return;
                    const { owner, repo } = splitRepo(activeRepo);
                    void ghAct('create-issue', () => client.ghCreateIssue({ owner, repo, title: issueTitle.trim() }));
                    setIssueTitle('');
                  }} disabled={ghBusy !== '' || !issueTitle.trim()}><Plus size={12} /> Issue</button>
                </div>

                <h5>Pull requests ({prs.length})</h5>
                {prs.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No open pull requests.</p> : prs.map((p) => (
                  <div key={p.number} className="gh-row">
                    <span>#{p.number} {p.title}</span>
                    <span className="row-actions">
                      <button className="btn secondary small" onClick={() => { const { owner, repo } = splitRepo(activeRepo); void ghAct('approve', () => client.ghReviewPr(owner, repo, p.number, 'APPROVE')); }} disabled={ghBusy !== ''}><Check size={12} /> Approve</button>
                    </span>
                  </div>
                ))}
                <h5>Issues ({issues.length})</h5>
                {issues.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No open issues.</p> : issues.map((i) => (
                  <div key={i.number} className="gh-row"><span>#{i.number} {i.title}</span><small>{i.labels.map((l) => l.name).join(', ')}</small></div>
                ))}
                <h5>GitHub Actions</h5>
                {runs.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No workflow runs.</p> : runs.slice(0, 5).map((r) => (
                  <div key={r.id} className="gh-row"><span>{r.name} — {r.conclusion || r.status}</span><small>{r.created_at}</small></div>
                ))}
              </>
            )}
          {output && <pre className="sol-output">{output.slice(-3000)}</pre>}
          {loading && <p className="muted" style={{ fontSize: 10 }}><Loader2 size={11} className="spin" /> Working…</p>}
        </>
      )}
    </div>
  );
}

// Keep TS happy about the unused ChevronDown import in tree-shaken builds.
export const _gitPanelIcons = { ChevronDown };
