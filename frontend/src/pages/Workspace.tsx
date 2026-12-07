import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, BarChart3, BriefcaseBusiness, Bug, Check, ChevronRight, Monitor, Plus, RefreshCw, Search, Send, Trash2, Users,
} from 'lucide-react';
import { api } from '../api/client';
import type { Project, Task, Issue, ActivityItem, Overview, AppUser, Announcement, ApiInvitation } from '../types';
import { TASK_STATUSES } from '../types';
import { PageHead, Card, Stat, StatusPill, ProgressBar, Spinner, ErrorBox, EmptyState, FormNotice, validateMin, toastText } from '../components/ui';
import type { Notify } from './types';

export function Teams({ notify }: { notify: Notify }) {
  const [users, setUsers] = useState<AppUser[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [invitations, setInvitations] = useState<ApiInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ username: '', email: '', display_name: '', password: '', role: 'developer' });
  const [formError, setFormError] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteProject, setInviteProject] = useState('');
  const [inviteRole, setInviteRole] = useState('developer');
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [contrib, setContrib] = useState<Record<number, { tasks_assigned: number; tasks_done: number; comments: number }>>({});
  const [busy, setBusy] = useState(false);
  const [pendingToken, setPendingToken] = useState('');
  const [otpEmail, setOtpEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpStep, setOtpStep] = useState<'email' | 'code'>('email');
  const [otpError, setOtpError] = useState('');
  const [mailStatus, setMailStatus] = useState<{ smtp_configured: boolean; resend_configured: boolean; brevo_configured: boolean; from: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [us, ps, ans, invs] = await Promise.all([
        api.listUsers().catch(() => []),
        api.listProjects().catch(() => []),
        api.listAnnouncements().catch(() => []),
        api.listInvitations().catch(() => []),
      ]);
      setUsers(Array.isArray(us) ? us : []);
      setProjects(Array.isArray(ps) ? ps : []);
      setAnnouncements(Array.isArray(ans) ? ans : []);
      setInvitations(Array.isArray(invs) ? invs : []);
      const map: Record<number, { tasks_assigned: number; tasks_done: number; comments: number }> = {};
      for (const u of (Array.isArray(us) ? us : [])) {
        try {
          const c = await api.userContributions(u.id);
          map[u.id] = { tasks_assigned: c.tasks_assigned, tasks_done: c.tasks_done, comments: c.comments };
        } catch { /* ignore */ }
      }
      setContrib(map);
    } catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

useEffect(() => { void api.mailStatus().then(setMailStatus).catch(() => setMailStatus(null)); }, []);

  const requestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpEmail.includes('@')) { setOtpError('Enter a valid email address.'); return; }
    setOtpError(''); setBusy(true);
    try {
      const r = await api.otpRequest(otpEmail.trim());
      setOtpStep('code');
      notify(`Code sent via ${r.via || 'email'} — check your inbox.`);
    } catch (err) { setOtpError(toastText(err)); } finally { setBusy(false); }
  };

  const verifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setOtpError(''); setBusy(true);
    try {
      const r = await api.otpVerify(otpEmail.trim(), otpCode);
      localStorage.setItem('md1106-auth-token', r.token);
      setOtpCode('');
      setOtpStep('email');
      notify(r.created_account ? `Account created for ${r.user.username} — welcome to NEXORA.` : `Logged in as ${r.user.username}.`);
      await load();
    } catch (err) { setOtpError(toastText(err)); } finally { setBusy(false); }
  };
  const register = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateMin(form.username, 'Username', 2) || validateMin(form.password, 'Password', 6);
    if (err) { setFormError(err); return; }
    if (!form.email.includes('@')) { setFormError('Enter a valid email.'); return; }
    setFormError(''); setBusy(true);
    try {
      const r = await api.register(form);
      localStorage.setItem('md1106-auth-token', r.token);
      setForm({ username: '', email: '', display_name: '', password: '', role: 'developer' });
      notify(`Account created for ${r.user.username} (${r.user.role}).`);
      await load();
    } catch (err2) { setFormError(toastText(err2)); } finally { setBusy(false); }
  };

  const removeUser = async (u: AppUser) => {
    if (!window.confirm(`Delete user ${u.username}? Their project memberships will be removed.`)) return;
    try { await api.deleteUser(u.id); notify('User deleted.'); await load(); }
    catch (e) { notify(toastText(e)); }
  };

  const sendInvite = async () => {
    if (!inviteEmail.trim() || !inviteEmail.includes('@')) { notify('Enter a valid invite email.'); return; }
    setBusy(true);
    try {
      const inv = await api.createInvitation({ email: inviteEmail.trim(), project_id: inviteProject ? Number(inviteProject) : null, role: inviteRole });
      setPendingToken(inv.token);
      setInviteEmail('');
      notify('Invitation created — share the token below with the invitee.');
      await load();
    } catch (e) { notify(toastText(e)); } finally { setBusy(false); }
  };

  const postAnnouncement = async () => {
    if (!annTitle.trim()) return;
    setBusy(true);
    try { await api.createAnnouncement({ title: annTitle.trim(), body: annBody.trim() }); setAnnTitle(''); setAnnBody(''); notify('Announcement posted.'); await load(); }
    catch (e) { notify(toastText(e)); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead eyebrow="WORKSPACE" title="Teams" desc="Real user accounts, roles, invitations and announcements — all persisted in the backend database."
        action={<button className="btn secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh</button>} />
      {loading ? <Spinner label="Loading team..." /> : error ? <ErrorBox message={error} onRetry={() => void load()} /> : (
        <>
          <Card>
            <h3>Create user account</h3>
            {formError && <FormNotice value={formError} />}
            <form onSubmit={register} className="form-inline">
              <input value={form.username} onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} placeholder="Username" aria-label="Username" />
              <input value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} placeholder="Email" aria-label="Email" />
              <input value={form.display_name} onChange={(e) => setForm((f) => ({ ...f, display_name: e.target.value }))} placeholder="Display name" aria-label="Display name" />
              <input type="password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} placeholder="Password (6+ chars)" aria-label="Password" />
              <select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))} aria-label="Role">
                <option>admin</option><option>developer</option><option>reviewer</option><option>viewer</option>
              </select>
              <button className="btn primary" type="submit" disabled={busy}><Plus size={15} /> Create user</button>
            </form>
            <p className="muted small-note">Passwords are hashed (PBKDF2) in the backend; login tokens are issued per session. The seeded single-developer flow keeps working without signing in.</p>
          </Card>

<Card style={{ marginTop: 16 }}>
            <h3>Login with email OTP</h3>
            <p className="muted small-note">Enter your email, we send a 6-digit code (10 minutes). First OTP login creates your account automatically.</p>
            {otpError && <FormNotice value={otpError} />}
            {otpStep === 'email' ? (
              <form className="form-inline" onSubmit={requestOtp}>
                <input type="email" value={otpEmail} onChange={(e) => setOtpEmail(e.target.value)} placeholder="you@gmail.com" aria-label="Email for OTP" />
                <button className="btn primary" type="submit" disabled={busy || !otpEmail.includes('@')}><Send size={14} /> Send code</button>
              </form>
            ) : (
              <form className="form-inline" onSubmit={verifyOtp}>
                <input value={otpCode} onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit code" aria-label="OTP code" inputMode="numeric" />
                <button className="btn primary" type="submit" disabled={busy || otpCode.length !== 6}><Check size={14} /> Verify & log in</button>
                <button type="button" className="btn secondary" onClick={() => { setOtpStep('email'); setOtpCode(''); }}>Use another email</button>
              </form>
            )}
            <p className="muted small-note">Sender: {mailStatus ? (mailStatus.brevo_configured ? `Brevo HTTPS (${mailStatus.from}) — all recipients` : mailStatus.smtp_configured ? `Gmail SMTP (${mailStatus.from})` : mailStatus.resend_configured ? `Resend (${mailStatus.from})` : 'not configured — set BREVO_API_KEY in backend/.env') : 'checking…'}</p>
          </Card>

          <Card style={{ marginTop: 16 }}>
            <h3>Users ({users.length})</h3>
            {users.length === 0 ? (
              <EmptyState icon={<Users size={20} />} title="No user accounts yet" desc="Create the first account above — alice13/bob13 style accounts from testing persist here too." />
            ) : (
              <div className="table-wrap"><table>
                <thead><tr><th>User</th><th>Email</th><th>Role</th><th>Contributions</th><th></th></tr></thead>
                <tbody>{users.map((u) => (
                  <tr key={u.id}>
                    <td><div className="member-cell"><span className="avatar small">{(u.display_name || u.username).split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span><b>{u.display_name || u.username}</b><small> @{u.username}</small></div></td>
                    <td>{u.email}</td>
                    <td><StatusPill value={u.role} /></td>
                    <td>{contrib[u.id] ? `${contrib[u.id].tasks_done}/${contrib[u.id].tasks_assigned} tasks · ${contrib[u.id].comments} comments` : '—'}</td>
                    <td><button className="btn danger small" onClick={() => void removeUser(u)}><Trash2 size={12} /> Delete</button></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </Card>

          <Card style={{ marginTop: 16 }}>
            <h3>Invitations</h3>
            <div className="form-inline" style={{ marginBottom: 10 }}>
              <input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="Invitee email" aria-label="Invitee email" />
              <select value={inviteProject} onChange={(e) => setInviteProject(e.target.value)} aria-label="Invite project">
                <option value="">No project</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
              </select>
              <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} aria-label="Invite role">
                <option>admin</option><option>developer</option><option>reviewer</option><option>viewer</option>
              </select>
              <button className="btn primary" onClick={() => void sendInvite()} disabled={busy || !inviteEmail.trim()}><Send size={14} /> Invite</button>
            </div>
            {pendingToken && <p className="sol-status">Invite token (share once): <code>{pendingToken}</code></p>}
            {invitations.length === 0 ? <p className="muted">No invitations yet.</p> : invitations.map((i) => (
              <div key={i.id} className="tool-row">
                <span>{i.email} · {i.role} · {i.status}</span>
                {i.status === 'pending' && <button className="btn danger small" onClick={() => void (async () => { try { await api.revokeInvitation(i.id); await load(); } catch (e) { notify(toastText(e)); } })()}>Revoke</button>}
              </div>
            ))}
          </Card>

          <Card style={{ marginTop: 16 }}>
            <h3>Announcements</h3>
            <div className="form-inline" style={{ marginBottom: 10 }}>
              <input value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} placeholder="Announcement title..." aria-label="Announcement title" />
              <input value={annBody} onChange={(e) => setAnnBody(e.target.value)} placeholder="Details..." aria-label="Announcement body" />
              <button className="btn primary" onClick={() => void postAnnouncement()} disabled={busy || !annTitle.trim()}><Plus size={14} /> Post</button>
            </div>
            {announcements.length === 0 ? <p className="muted">No announcements yet.</p> : announcements.map((a) => (
              <div key={a.id} className="announcement-row">
                <b>{a.title}</b> <span className="muted">{a.author} · {a.created}</span>
                {a.body && <p style={{ margin: '4px 0 0' }}>{a.body}</p>}
              </div>
            ))}
          </Card>
        </>
      )}
    </>
  );
}

export function ActivityPage({ notify }: { notify: Notify }) {
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('All');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setItems(await api.listActivity()); }
    catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const kinds = ['All', ...Array.from(new Set(items.map((a) => a.kind)))];
  const shown = items.filter((a) => filter === 'All' || a.kind === filter);

  return (
    <>
      <PageHead eyebrow="WORKSPACE" title="Activity" desc="A timeline of workspace changes and project events."
        action={<button className="btn secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh</button>} />
      {loading ? <Spinner label="Loading activity…" /> : error ? <ErrorBox message={error} onRetry={() => void load()} /> : items.length === 0 ? (
        <Card><EmptyState icon={<Activity size={20} />} title="No activity yet" desc="Create a project, task or pull request and events will appear here." /></Card>
      ) : (
        <Card>
          <div className="toolbar-row">
            {kinds.map((k) => <button key={k} className={'chip ' + (filter === k ? 'active' : '')} onClick={() => setFilter(k)}>{k}</button>)}
            <span className="muted">{shown.length} events</span>
          </div>
          {shown.length === 0 ? <p className="muted">No events of this type.</p> : (
            <div className="activity-list">
              {shown.map((a) => (
                <div className="activity-row" key={a.id}>
                  <span className="activity-dot" />
                  <div><b>{a.text}</b><small>{a.created}</small></div>
                  <StatusPill value={a.kind} />
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </>
  );
}

export function Analytics() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [ps, ts, is, ov] = await Promise.all([api.listProjects(), api.listTasks(), api.listIssues(), api.overview()]);
      setProjects(ps); setTasks(ts); setIssues(is); setOverview(ov);
    } catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <Spinner label="Loading analytics…" />;
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />;

  const done = tasks.filter((t) => t.status === 'Done').length;
  const rate = tasks.length ? Math.round((done / tasks.length) * 100) : 0;

  return (
    <>
      <PageHead eyebrow="INSIGHTS" title="Analytics" desc="A snapshot of project delivery and workspace health." />
      <div className="stats-grid">
        <Stat label="Projects" value={String(overview?.projects ?? projects.length)} meta="Registered projects" icon={<BriefcaseBusiness />} />
        <Stat label="Tasks completed" value={String(done)} meta="Across current tasks" icon={<Check />} />
        <Stat label="Completion rate" value={`${rate}%`} meta="Task completion" icon={<BarChart3 />} />
        <Stat label="Open issues" value={String(issues.filter((i) => i.status !== 'Closed').length)} meta="Needs attention" icon={<Bug />} />
      </div>
      <div className="dashboard-grid" style={{ marginTop: 16 }}>
        <Card>
          <h3>Project progress</h3>
          {projects.length === 0 ? <p className="muted">No projects yet.</p> : projects.map((p) => (
            <div className="analytics-row" key={p.id}>
              <span>{p.name}</span><ProgressBar value={p.progress} /><b>{p.progress}%</b>
            </div>
          ))}
        </Card>
        <Card>
          <h3>Task status breakdown</h3>
          {TASK_STATUSES.map((s) => {
            const n = tasks.filter((t) => t.status === s).length;
            const pct = tasks.length ? Math.round((n / tasks.length) * 100) : 0;
            return (
              <div className="analytics-row" key={s}>
                <span>{s}</span><ProgressBar value={pct} /><b>{n}</b>
              </div>
            );
          })}
        </Card>
      </div>
    </>
  );
}

export function SettingsPage({ notify, bump }: { notify: Notify; bump: () => void }) {
  const [health, setHealth] = useState('');
  const [checking, setChecking] = useState(false);
  const [seedMsg, setSeedMsg] = useState('');
  const [seeding, setSeeding] = useState(false);
  const navigate = useNavigate();

  const checkBackend = async () => {
    setChecking(true); setHealth('');
    try {
      const h = await api.health();
      setHealth(`Connected: ${h.service} (${h.status})`);
      notify('Backend connection OK.');
    } catch (e) { setHealth(`Backend unreachable: ${toastText(e)}`); }
    finally { setChecking(false); }
  };

  const runSeed = async () => {
    setSeeding(true); setSeedMsg('');
    try {
      const r = await fetch('/api/seed', { method: 'POST' });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data?.detail || `Seed failed (${r.status})`);
      setSeedMsg(data?.message || 'Seed complete.');
      notify('Demo data loaded.');
      bump();
    } catch (e) { setSeedMsg(toastText(e)); } finally { setSeeding(false); }
  };

  return (
    <>
      <PageHead eyebrow="PREFERENCES" title="Settings" desc="Manage workspace preferences, integrations and local development access." />
      <div className="settings-grid">
        <Card>
          <h3>Workspace preferences</h3>
          <SettingRow title="Appearance" sub="Light glassmorphism · Leaf green" action={<StatusPill value="Active" />} />
          <SettingRow title="Editor font" sub="Geist Mono · 13px" action={<StatusPill value="Active" />} />
          <SettingRow title="Theme color" sub="#F7FBF6 canvas · #0E7F00 primary" action={<StatusPill value="NEXORA" />} />
          <SettingRow title="PWA installation" sub="Install through Chrome or Edge menu (icons pending)" action={<StatusPill value="Shell" />} />
        </Card>
        <Card>
          <h3>Integrations</h3>
          <SettingRow title="Backend API" sub={health || 'Not checked yet — http://127.0.0.1:8000'} action={
            <button className="btn secondary small" onClick={() => void checkBackend()} disabled={checking}>{checking ? 'Checking…' : 'Check connection'}</button>} />
          <SettingRow title="GitHub" sub="Not connected — arrives with OAuth in a later phase" action={<StatusPill value="Planned" />} />
          <SettingRow title="AI provider" sub="Configure securely on the backend in a later phase" action={<StatusPill value="Planned" />} />
          <SettingRow title="Windows Local Agent" sub="127.0.0.1:4317 — connect from Code Workspace" action={
            <button className="btn secondary small" onClick={() => navigate('/code')}><Monitor size={14} /> Open</button>} />
          <SettingRow title="Demo data" sub="Load sample projects, tasks, issues and docs" action={
            <button className="btn secondary small" onClick={() => void runSeed()} disabled={seeding}>{seeding ? 'Loading…' : 'Load demo data'}</button>} />
          {seedMsg && <p className="muted small-note">{seedMsg}</p>}
        </Card>
      </div>
    </>
  );
}

function SettingRow({ title, sub, action }: { title: string; sub: string; action?: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div><b>{title}</b><small>{sub}</small></div>
      {action || <ChevronRight size={16} />}
    </div>
  );
}

export function SearchPage({ notify }: { notify: Notify }) {
  const location = useLocation();
  const q = new URLSearchParams(location.search).get('q') || '';
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [ps, ts, is] = await Promise.all([api.listProjects(), api.listTasks(), api.listIssues()]);
      setProjects(ps); setTasks(ts); setIssues(is);
    } catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const needle = q.trim().toLowerCase();
  const hitP = needle ? projects.filter((p) => (p.name + ' ' + p.code + ' ' + p.description).toLowerCase().includes(needle)) : [];
  const hitT = needle ? tasks.filter((t) => (t.title + ' ' + t.code).toLowerCase().includes(needle)) : [];
  const hitI = needle ? issues.filter((i) => (i.title + ' ' + i.code).toLowerCase().includes(needle)) : [];
  const total = hitP.length + hitT.length + hitI.length;

  return (
    <>
      <PageHead eyebrow="SEARCH" title={q ? `Results for "${q}"` : 'Search'} desc={loading ? 'Searching…' : `${total} result${total === 1 ? '' : 's'} across projects, tasks and issues.`} />
      {loading ? <Spinner label="Searching…" /> : error ? <ErrorBox message={error} onRetry={() => void load()} /> : !needle ? (
        <Card><EmptyState icon={<Search size={20} />} title="Type to search" desc="Use the search box in the top bar (Ctrl+K) to search the workspace." /></Card>
      ) : total === 0 ? (
        <Card><EmptyState icon={<Search size={20} />} title="Nothing found" desc={`No projects, tasks or issues match "${q}".`} /></Card>
      ) : (
        <div className="search-results">
          {hitP.length > 0 && (
            <Card><h3>Projects ({hitP.length})</h3>
              {hitP.map((p) => (
                <button key={p.id} className="search-row" onClick={() => navigate(`/projects/${p.id}/overview`)}>
                  <b>{p.name}</b><small>{p.code} · {p.status}</small>
                </button>
              ))}
            </Card>
          )}
          {hitT.length > 0 && (
            <Card><h3>Tasks ({hitT.length})</h3>
              {hitT.map((t) => (
                <button key={t.id} className="search-row" onClick={() => navigate('/tasks')}>
                  <b>{t.title}</b><small>{t.code} · {t.status}</small>
                </button>
              ))}
            </Card>
          )}
          {hitI.length > 0 && (
            <Card><h3>Issues ({hitI.length})</h3>
              {hitI.map((i) => (
                <button key={i.id} className="search-row" onClick={() => navigate('/issues')}>
                  <b>{i.title}</b><small>{i.code} · {i.kind} · {i.status}</small>
                </button>
              ))}
            </Card>
          )}
        </div>
      )}
    </>
  );
}
