import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowUpRight, BarChart3, BookOpen, Bug, CheckSquare, ChevronRight, FolderOpen, GitBranch, GitPullRequest, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { Project, Task, Issue, ProjectModule, Milestone, ProjectHealth } from '../types';
import { PROJECT_STATUSES, PROJECT_TEMPLATES } from '../types';
import { PageHead, Card, Stat, StatusPill, ProgressBar, Spinner, ErrorBox, EmptyState, Field, Modal, SubmitButton, FormNotice, validateMin, toastText } from '../components/ui';
import type { Notify } from './types';

type ProjectForm = { code: string; name: string; description: string; status: string; progress: number };

export function ProjectFormModal({ initial, existingCodes, onClose, onSave }: {
  initial?: Project; existingCodes: string[]; onClose: () => void;
  onSave: (data: Omit<Project, 'id'>) => Promise<void>;
}) {
  const [form, setForm] = useState<ProjectForm>(initial
    ? { code: initial.code, name: initial.name, description: initial.description, status: initial.status, progress: initial.progress }
    : { code: '', name: '', description: '', status: 'Planning', progress: 0 });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (k: keyof ProjectForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: k === 'progress' ? Number(e.target.value) : e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const codeErr = validateMin(form.code, 'Project code', 2) || (existingCodes.some((c) => c.toUpperCase() === form.code.trim().toUpperCase()) && form.code !== initial?.code ? 'This code is already used by another project.' : undefined);
    if (codeErr) errs.code = codeErr;
    const nameErr = validateMin(form.name, 'Project name', 2);
    if (nameErr) errs.name = nameErr;
    setErrors(errs); setServerError('');
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await onSave({ code: form.code.trim(), name: form.name.trim(), description: form.description, status: form.status, progress: form.progress });
      onClose();
    } catch (err) { setServerError(toastText(err)); } finally { setBusy(false); }
  };

  return (
    <Modal title={initial ? 'Edit project' : 'Create project'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <FormNotice value={serverError} />
        <div className="form-grid">
          <Field label="Project code" error={errors.code} hint="Short unique code, e.g. NEXORA">
            <input value={form.code} onChange={set('code')} placeholder="NEXORA" disabled={busy} />
          </Field>
          <Field label="Name" error={errors.name}>
            <input value={form.name} onChange={set('name')} placeholder="Project name" disabled={busy} />
          </Field>
          <Field label="Status">
            <select value={form.status} onChange={set('status')} disabled={busy}>
              {PROJECT_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label={`Progress: ${form.progress}%`}>
            <input type="range" min={0} max={100} step={5} value={form.progress} onChange={set('progress')} disabled={busy} />
          </Field>
          <Field label="Description">
            <textarea rows={3} value={form.description} onChange={set('description')} placeholder="What is this project about?" disabled={busy} />
          </Field>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
          <SubmitButton busy={busy} label={initial ? 'Save changes' : 'Create project'} />
        </div>
      </form>
    </Modal>
  );
}

export function Projects({ notify, bump, refreshKey }: { notify: Notify; bump: () => void; refreshKey: number }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setProjects(await api.listProjects()); }
    catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const duplicate = async (p: Project) => {
    try { const c = await api.duplicateProject(p.id); setProjects((xs) => [c, ...xs]); notify(`Duplicated as ${c.code}.`); bump(); }
    catch (e) { notify(toastText(e)); }
  };

  const toggleArchive = async (p: Project) => {
    try { const u = await api.archiveProject(p.id); setProjects((xs) => xs.map((x) => (x.id === p.id ? u : x))); notify(u.archived ? 'Project archived.' : 'Project restored.'); bump(); }
    catch (e) { notify(toastText(e)); }
  };

  const remove = async (p: Project) => {
    if (!window.confirm(`Delete project "${p.name}" (${p.code})? Its tasks will be kept unassigned.`)) return;
    try { await api.deleteProject(p.id); setProjects((xs) => xs.filter((x) => x.id !== p.id)); notify('Project deleted.'); bump(); }
    catch (e) { notify(toastText(e)); }
  };

  return (
    <>
      <PageHead eyebrow="WORKSPACE" title="Projects" desc="Organize your software projects and development work."
        action={<button className="btn primary" onClick={() => setShowCreate(true)}><Plus size={16} /> Create project</button>} />
      {loading ? <Spinner label="Loading projects…" /> : error ? <ErrorBox message={error} onRetry={() => void load()} /> : (
        <Card>
          {projects.length === 0 ? (
            <EmptyState icon={<FolderOpen size={20} />} title="No projects yet" desc="Create your first project. Tasks, issues and docs can be linked to it."
              action={<button className="btn primary small" onClick={() => setShowCreate(true)}><Plus size={14} /> Create project</button>} />
          ) : (
            <div className="project-cards">
              {projects.map((p, i) => (
                <div className="project-card" key={p.id}>
                  <div className="project-card-top">
                    <div className={'project-symbol symbol-' + (i % 3)}><FolderOpen /></div>
                    <StatusPill value={p.status} />
                  </div>
                  <h3>{p.name}</h3>
                  <p>{p.description || 'No description.'}</p>
                  <ProgressBar value={p.progress} />
                  <div className="project-meta"><span>{p.code}{(p as Project).archived ? ' · Archived' : ''}</span><b>{p.progress}% complete</b></div>
                  <div className="card-actions">
                    <button className="btn secondary small" onClick={() => navigate(`/projects/${p.id}/overview`)}>Overview</button>
                    <button className="btn secondary small" onClick={() => setEditing(p)}>Edit</button>
                    <button className="btn secondary small" onClick={() => void duplicate(p)}>Duplicate</button>
                    <button className="btn secondary small" onClick={() => void toggleArchive(p)}>{(p as Project).archived ? 'Restore' : 'Archive'}</button>
                    <button className="btn danger small" onClick={() => void remove(p)} aria-label={`Delete ${p.name}`}><Trash2 size={14} /> Delete</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
      {showCreate && (
        <ProjectFormModal existingCodes={projects.map((p) => p.code)} onClose={() => setShowCreate(false)}
          onSave={async (data) => { const created = await api.createProject(data); setProjects((xs) => [created, ...xs]); notify('Project created.'); bump(); }} />
      )}
      {editing && (
        <ProjectFormModal initial={editing} existingCodes={projects.map((p) => p.code)} onClose={() => setEditing(null)}
          onSave={async (data) => { const updated = await api.updateProject(editing.id, data); setProjects((xs) => xs.map((x) => (x.id === editing.id ? updated : x))); notify('Project updated.'); bump(); }} />
      )}
    </>
  );
}

function ModulesMilestones({ projectId, notify }: { projectId: number; notify: Notify }) {
  const [modules, setModules] = useState<ProjectModule[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [health, setHealth] = useState<ProjectHealth | null>(null);
  const [modName, setModName] = useState('');
  const [msName, setMsName] = useState('');
  const [msDue, setMsDue] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [mods, mss, h] = await Promise.all([
        api.listModules(projectId).catch(() => []),
        api.listMilestones(projectId).catch(() => []),
        api.projectHealth(projectId).catch(() => null),
      ]);
      setModules(Array.isArray(mods) ? mods : []);
      setMilestones(Array.isArray(mss) ? mss : []);
      setHealth(h);
    } catch { /* keep previous */ }
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const addModule = async () => {
    if (!modName.trim()) return;
    setBusy(true);
    try { await api.createModule(projectId, { name: modName.trim() }); setModName(''); await load(); notify('Module added.'); }
    catch (e) { notify(toastText(e)); } finally { setBusy(false); }
  };

  const addMilestone = async () => {
    if (!msName.trim()) return;
    setBusy(true);
    try { await api.createMilestone(projectId, { name: msName.trim(), due: msDue.trim() }); setMsName(''); setMsDue(''); await load(); notify('Milestone added.'); }
    catch (e) { notify(toastText(e)); } finally { setBusy(false); }
  };

  const cycleMilestone = async (m: Milestone) => {
    const next = m.status === 'Planned' ? 'Active' : m.status === 'Active' ? 'Done' : 'Planned';
    try { await api.updateMilestone(m.id, { name: m.name, due: m.due, status: next }); await load(); }
    catch (e) { notify(toastText(e)); }
  };

  return (
    <>
      {health && (
        <Card className="health-card">
          <div className="card-head"><div><h3>Project health</h3><p>Score from task completion, overdue work and status</p></div>
            <StatusPill value={health.label} /></div>
          <div className="health-row">
            <strong>{health.score}/100</strong>
            <ProgressBar value={health.score} />
            <span className="muted">{health.done}/{health.tasks} tasks done · {health.overdue_today} due today · {health.modules} modules · {health.milestones} milestones</span>
          </div>
        </Card>
      )}
      <div className="dashboard-grid">
        <Card>
          <div className="card-head"><div><h3>Modules</h3><p>Logical areas of this project</p></div></div>
          <div className="form-inline" style={{ marginBottom: 8 }}>
            <input value={modName} onChange={(e) => setModName(e.target.value)} placeholder="Module name..." aria-label="Module name" />
            <button className="btn primary small" onClick={() => void addModule()} disabled={busy || !modName.trim()}><Plus size={13} /> Add</button>
          </div>
          {modules.length === 0 ? <p className="muted">No modules yet.</p> : modules.map((m) => (
            <div key={m.id} className="tool-row">
              <span><b>{m.name}</b><small> {m.description || ''}</small></span>
              <button className="btn danger small" onClick={() => void (async () => { try { await api.deleteModule(m.id); await load(); } catch (e) { notify(toastText(e)); } })()} aria-label="Delete module"><Trash2 size={12} /></button>
            </div>
          ))}
        </Card>
        <Card>
          <div className="card-head"><div><h3>Milestones</h3><p>Click a status to advance it</p></div></div>
          <div className="form-inline" style={{ marginBottom: 8 }}>
            <input value={msName} onChange={(e) => setMsName(e.target.value)} placeholder="Milestone name..." aria-label="Milestone name" />
            <input value={msDue} onChange={(e) => setMsDue(e.target.value)} placeholder="Due (e.g. Dec 31)" aria-label="Milestone due" style={{ maxWidth: 130 }} />
            <button className="btn primary small" onClick={() => void addMilestone()} disabled={busy || !msName.trim()}><Plus size={13} /> Add</button>
          </div>
          {milestones.length === 0 ? <p className="muted">No milestones yet.</p> : milestones.map((m) => (
            <div key={m.id} className="tool-row">
              <span><b>{m.name}</b><small> {m.due || 'no due date'}</small></span>
              <button className="chip" onClick={() => void cycleMilestone(m)} title="Advance status"><StatusPill value={m.status} /></button>
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}

export function ProjectOverview({ notify }: { notify: Notify; bump: () => void }) {
  const { id } = useParams();
  const pid = Number(id);
  const [project, setProject] = useState<Project | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [p, ts, is] = await Promise.all([api.getProject(pid), api.listTasks(pid), api.listIssues()]);
      setProject(p); setTasks(ts); setIssues(is);
    } catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, [pid]);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <Spinner label="Loading project…" />;
  if (error || !project) return <ErrorBox message={error || 'Project not found.'} onRetry={() => void load()} />;

  const done = tasks.filter((t) => t.status === 'Done').length;
  const showModules = <ModulesMilestones projectId={pid} notify={notify} />;

  return (
    <>
      <button className="btn secondary small back-btn" onClick={() => navigate('/projects')}><ChevronRight size={14} className="flip" /> All projects</button>
      <PageHead eyebrow={project.code} title={project.name} desc={project.description || 'No description.'}
        action={<StatusPill value={project.status} />} />
      {showModules}
      <div className="stats-grid three">
        <Stat label="Progress" value={`${project.progress}%`} meta="Overall completion" icon={<BarChart3 />} />
        <Stat label="Tasks" value={`${done}/${tasks.length}`} meta="Completed tasks" icon={<CheckSquare />} />
        <Stat label="Open issues" value={String(issues.filter((i) => i.status !== 'Closed').length)} meta="Across the workspace" icon={<Bug />} />
      </div>
      <div className="dashboard-grid">
        <Card>
          <div className="card-head"><div><h3>Project tasks</h3><p>Tasks linked to this project</p></div>
            <Link to="/tasks" className="text-link">Open board <ArrowUpRight size={14} /></Link></div>
          {tasks.length === 0 ? (
            <EmptyState icon={<CheckSquare size={20} />} title="No tasks linked yet" desc="Link tasks to this project from the Tasks page."
              action={<button className="btn primary small" onClick={() => navigate('/tasks')}><Plus size={14} /> Go to tasks</button>} />
          ) : (
            <div className="table-wrap"><table>
              <thead><tr><th>Task</th><th>Status</th><th>Priority</th><th>Due</th></tr></thead>
              <tbody>{tasks.map((t) => (
                <tr key={t.id}><td><b>{t.title}</b><small>{t.code}</small></td>
                  <td><StatusPill value={t.status} /></td><td><StatusPill value={t.priority} /></td><td>{t.due}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
        <Card>
          <div className="card-head"><div><h3>Quick links</h3><p>Related workspace areas</p></div></div>
          <div className="quick-grid">
            <Link to="/repository"><GitBranch /><b>Repository</b><small>Branches and remotes</small></Link>
            <Link to="/pull-requests"><GitPullRequest /><b>Pull requests</b><small>Reviews and merges</small></Link>
            <Link to="/issues"><Bug /><b>Issues</b><small>Bugs and blockers</small></Link>
            <Link to="/docs"><BookOpen /><b>Documentation</b><small>Specs and guides</small></Link>
          </div>
          <button className="btn secondary small" onClick={() => notify('Project overview is read-only here. Edit from the Projects page.')}>About this view</button>
        </Card>
      </div>
    </>
  );
}
