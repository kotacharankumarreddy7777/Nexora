import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { GitBranch, GitPullRequest, Globe, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { Branch, PullRequest } from '../types';
import { PR_STATUSES } from '../types';
import { PageHead, Card, Stat, StatusPill, Spinner, ErrorBox, EmptyState, Field, Modal, SubmitButton, FormNotice, validateMin, toastText } from '../components/ui';
import type { Notify } from './types';

export function Repository({ notify, bump }: { notify: Notify; bump: () => void }) {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [prs, setPrs] = useState<PullRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [fromBranch, setFromBranch] = useState('main');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'branches' | 'prs'>('branches');
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [bs, ps] = await Promise.all([api.listBranches(), api.listPullRequests()]);
      setBranches(bs); setPrs(ps);
      const def = bs.find((b) => b.is_default);
      if (def) setFromBranch(def.name);
    } catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) { notify('Enter a branch name first.'); return; }
    if (branches.some((b) => b.name === n)) { notify('A branch with this name already exists.'); return; }
    setBusy(true);
    try {
      const created = await api.createBranch({ name: n, from_branch: fromBranch, ahead: 0, behind: 0, last_commit: '' });
      setBranches((bs) => [...bs, created]); setName(''); notify('Branch created.'); bump();
    } catch (err) { notify(toastText(err)); } finally { setBusy(false); }
  };

  const remove = async (b: Branch) => {
    if (!window.confirm(`Delete branch "${b.name}"?`)) return;
    try { await api.deleteBranch(b.id); setBranches((bs) => bs.filter((x) => x.id !== b.id)); notify('Branch deleted.'); bump(); }
    catch (e) { notify(toastText(e)); }
  };

  return (
    <>
      <PageHead eyebrow="SOURCE CONTROL" title="Repository" desc="Manage branches, commits and synchronization for your project."
        action={<button className="btn primary" onClick={() => navigate('/pull-requests')}><GitPullRequest size={16} /> Pull requests</button>} />
      {loading ? <Spinner label="Loading repository…" /> : error ? <ErrorBox message={error} onRetry={() => void load()} /> : (
        <>
          <div className="stats-grid three">
            <Stat label="Current branch" value={branches.find((b) => b.is_default)?.name || '—'} meta="Default branch" icon={<GitBranch />} />
            <Stat label="Branches" value={String(branches.length)} meta="Tracked locally" icon={<GitBranch />} />
            <Stat label="Remote status" value={prs.length ? `${prs.filter((p) => p.status === 'Open').length} open PRs` : 'Not linked'} meta="GitHub not connected yet" icon={<Globe />} />
          </div>
          <Card>
            <div className="panel-tabs inline">
              <button className={tab === 'branches' ? 'selected' : ''} onClick={() => setTab('branches')}>Branches</button>
              <button className={tab === 'prs' ? 'selected' : ''} onClick={() => setTab('prs')}>Pull requests</button>
            </div>
            {tab === 'branches' ? (
              <>
                <form onSubmit={create} className="form-inline">
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New branch name, e.g. feature/search" disabled={busy} aria-label="New branch name" />
                  <select value={fromBranch} onChange={(e) => setFromBranch(e.target.value)} disabled={busy} aria-label="Branch from">
                    {branches.map((b) => <option key={b.id} value={b.name}>{b.name}</option>)}
                  </select>
                  <button className="btn primary" type="submit" disabled={busy}><Plus size={15} /> Create branch</button>
                </form>
                {branches.length === 0 ? (
                  <EmptyState icon={<GitBranch size={20} />} title="No branches yet" desc="Create a branch to start organising your work." />
                ) : (
                  <div className="table-wrap"><table>
                    <thead><tr><th>Branch</th><th>From</th><th>Ahead / Behind</th><th>Last commit</th><th></th></tr></thead>
                    <tbody>{branches.map((b) => (
                      <tr key={b.id}>
                        <td><b>{b.name}</b>{b.is_default ? <small>default</small> : null}</td>
                        <td>{b.from_branch}</td>
                        <td>{b.ahead} / {b.behind}</td>
                        <td>{b.last_commit || '—'}</td>
                        <td>{b.is_default ? <StatusPill value="Default" /> : (
                          <button className="btn danger small" onClick={() => void remove(b)}><Trash2 size={13} /> Delete</button>)}
                        </td>
                      </tr>
                    ))}</tbody>
                  </table></div>
                )}
              </>
            ) : prs.length === 0 ? (
              <EmptyState icon={<GitPullRequest size={20} />} title="No pull requests" desc="Open one from the Pull requests page."
                action={<button className="btn primary small" onClick={() => navigate('/pull-requests')}><Plus size={14} /> New pull request</button>} />
            ) : (
              <div className="table-wrap"><table>
                <thead><tr><th>#</th><th>Title</th><th>From → To</th><th>Status</th><th>Checks</th></tr></thead>
                <tbody>{prs.map((p) => (
                  <tr key={p.id}><td>#{p.number}</td><td><b>{p.title}</b></td>
                    <td>{p.head_branch} → {p.base_branch}</td><td><StatusPill value={p.status} /></td><td>{p.checks}</td></tr>
                ))}</tbody>
              </table></div>
            )}
            <p className="muted small-note">Connect the local agent from the Code Workspace to inspect a real Git working tree on this machine.</p>
          </Card>
        </>
      )}
    </>
  );
}

export function PullRequests({ notify, bump }: { notify: Notify; bump: () => void }) {
  const [prs, setPrs] = useState<PullRequest[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ title: '', head_branch: '', base_branch: 'main', description: '' });
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('All');

  const branchNames = branches.map((b) => b.name);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [ps, bs] = await Promise.all([api.listPullRequests(), api.listBranches()]);
      setPrs(ps); setBranches(bs);
      const def = bs.find((b) => b.is_default);
      setForm((f) => ({ ...f, base_branch: def ? def.name : 'main', head_branch: f.head_branch || (bs.find((b) => !b.is_default)?.name || '') }));
    } catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const setStatus = async (p: PullRequest, status: string) => {
    try {
      const updated = await api.updatePullRequest(p.id, { status });
      setPrs((ps) => ps.map((x) => (x.id === p.id ? updated : x)));
      notify(status === 'Merged' ? 'Pull request merged.' : `Pull request ${status.toLowerCase()}.`);
      bump();
    } catch (e) { notify(toastText(e)); }
  };

  const remove = async (p: PullRequest) => {
    if (!window.confirm(`Delete pull request #${p.number}?`)) return;
    try { await api.deletePullRequest(p.id); setPrs((ps) => ps.filter((x) => x.id !== p.id)); notify('Pull request deleted.'); bump(); }
    catch (e) { notify(toastText(e)); }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setFormError('');
    const titleErr = validateMin(form.title, 'Title', 2);
    if (titleErr) { setFormError(titleErr); return; }
    if (!form.head_branch) { setFormError('Choose a source branch.'); return; }
    if (form.head_branch === form.base_branch) { setFormError('Source and target branches must differ.'); return; }
    setBusy(true);
    try {
      const created = await api.createPullRequest({
        title: form.title.trim(), head_branch: form.head_branch, base_branch: form.base_branch,
        status: 'Open', author: 'You', description: form.description, checks: 'Pending',
      });
      setPrs((ps) => [created, ...ps]); setShowCreate(false);
      setForm({ title: '', head_branch: '', base_branch: 'main', description: '' });
      notify('Pull request opened.'); bump();
    } catch (err) { setFormError(toastText(err)); } finally { setBusy(false); }
  };

  const shown = prs.filter((p) => filter === 'All' || p.status === filter);

  return (
    <>
      <PageHead eyebrow="CODE REVIEW" title="Pull Requests" desc="Review proposed changes before merging them into your main branch."
        action={<button className="btn primary" onClick={() => setShowCreate(true)}><Plus size={16} /> New pull request</button>} />
      {loading ? <Spinner label="Loading pull requests…" /> : error ? <ErrorBox message={error} onRetry={() => void load()} /> : (
        <Card>
          <div className="toolbar-row">
            {['All', ...PR_STATUSES].map((s) => (
              <button key={s} className={'chip ' + (filter === s ? 'active' : '')} onClick={() => setFilter(s)}>{s}</button>
            ))}
            <span className="muted">{shown.length} shown</span>
          </div>
          {shown.length === 0 ? (
            <EmptyState icon={<GitPullRequest size={20} />} title="No pull requests" desc="Open a pull request to propose merging a branch."
              action={<button className="btn primary small" onClick={() => setShowCreate(true)}><Plus size={14} /> New pull request</button>} />
          ) : (
            <div className="table-wrap"><table>
              <thead><tr><th>#</th><th>Title</th><th>Branch</th><th>Status</th><th>Checks</th><th>Actions</th></tr></thead>
              <tbody>{shown.map((p) => (
                <tr key={p.id}>
                  <td>#{p.number}</td>
                  <td><b>{p.title}</b><small>{p.description || p.author}</small></td>
                  <td>{p.head_branch} → {p.base_branch}</td>
                  <td><StatusPill value={p.status} /></td>
                  <td>{p.checks}</td>
                  <td><div className="row-actions">
                    {p.status === 'Open' && <>
                      <button className="btn primary small" onClick={() => void setStatus(p, 'Merged')}>Merge</button>
                      <button className="btn secondary small" onClick={() => void setStatus(p, 'Closed')}>Close</button>
                    </>}
                    {p.status !== 'Open' && (
                      <button className="btn secondary small" onClick={() => void setStatus(p, 'Open')}>Reopen</button>
                    )}
                    <button className="btn danger small" onClick={() => void remove(p)} aria-label="Delete pull request"><Trash2 size={14} /></button>
                  </div></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      )}
      {showCreate && (
        <Modal title="New pull request" onClose={() => setShowCreate(false)} wide>
          <form onSubmit={create} noValidate>
            <FormNotice value={formError} />
            <div className="form-grid">
              <Field label="Title" error={formError && form.title.trim().length < 2 ? formError : undefined}>
                <input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="e.g. Add emergency alert flow" disabled={busy} />
              </Field>
              <Field label="Source branch (head)">
                <select value={form.head_branch} onChange={(e) => setForm((f) => ({ ...f, head_branch: e.target.value }))} disabled={busy}>
                  <option value="">Select a branch…</option>
                  {branchNames.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </Field>
              <Field label="Target branch (base)">
                <select value={form.base_branch} onChange={(e) => setForm((f) => ({ ...f, base_branch: e.target.value }))} disabled={busy}>
                  {branchNames.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </Field>
              <Field label="Description">
                <textarea rows={3} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} disabled={busy} />
              </Field>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn secondary" onClick={() => setShowCreate(false)}>Cancel</button>
              <SubmitButton busy={busy} label="Open pull request" />
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
