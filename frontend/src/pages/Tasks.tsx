import React, { useCallback, useEffect, useState } from 'react';
import { Check, CheckSquare, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { Project, Task, Subtask, ApiComment, ApiAttachment, ApiDependency } from '../types';
import { TASK_STATUSES, PRIORITIES } from '../types';
import { PageHead, Card, StatusPill, Spinner, ErrorBox, EmptyState, Field, Modal, SubmitButton, FormNotice, validateMin, toastText } from '../components/ui';
import type { Notify } from './types';

type TaskForm = { code: string; title: string; description: string; status: string; priority: string; assignee: string; due: string; project_id: string };

export function TaskFormModal({ initial, projects, existingCodes, onClose, onSave }: {
  initial?: Task; projects: Project[]; existingCodes: string[]; onClose: () => void;
  onSave: (data: Omit<Task, 'id' | 'parent_id'>) => Promise<void>;
}) {
  const [form, setForm] = useState<TaskForm>(initial
    ? { code: initial.code, title: initial.title, description: initial.description, status: initial.status, priority: initial.priority, assignee: initial.assignee, due: initial.due, project_id: initial.project_id ? String(initial.project_id) : '' }
    : { code: '', title: '', description: '', status: 'Todo', priority: 'Medium', assignee: 'You', due: 'Unscheduled', project_id: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof TaskForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const codeErr = validateMin(form.code, 'Task code', 2) || (existingCodes.some((c) => c.toUpperCase() === form.code.trim().toUpperCase()) && form.code !== initial?.code ? 'This code is already used by another task.' : undefined);
    if (codeErr) errs.code = codeErr;
    const titleErr = validateMin(form.title, 'Title', 2);
    if (titleErr) errs.title = titleErr;
    setErrors(errs); setServerError('');
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await onSave({
        code: form.code.trim(), title: form.title.trim(), description: form.description,
        status: form.status, priority: form.priority, assignee: form.assignee.trim() || 'You',
        due: form.due.trim() || 'Unscheduled', project_id: form.project_id ? Number(form.project_id) : null,
      });
      onClose();
    } catch (err) { setServerError(toastText(err)); } finally { setBusy(false); }
  };

  return (
    <Modal title={initial ? 'Edit task' : 'Create task'} onClose={onClose} wide>
      <form onSubmit={submit} noValidate>
        <FormNotice value={serverError} />
        <div className="form-grid">
          <Field label="Task code" error={errors.code} hint="Unique code, e.g. MD-108">
            <input value={form.code} onChange={set('code')} placeholder="MD-108" disabled={busy} />
          </Field>
          <Field label="Title" error={errors.title}>
            <input value={form.title} onChange={set('title')} placeholder="What needs to be done?" disabled={busy} />
          </Field>
          <Field label="Project">
            <select value={form.project_id} onChange={set('project_id')} disabled={busy}>
              <option value="">No project</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
            </select>
          </Field>
          <Field label="Status">
            <select value={form.status} onChange={set('status')} disabled={busy}>
              {TASK_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Priority">
            <select value={form.priority} onChange={set('priority')} disabled={busy}>
              {PRIORITIES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Assignee">
            <input value={form.assignee} onChange={set('assignee')} disabled={busy} />
          </Field>
          <Field label="Due">
            <input value={form.due} onChange={set('due')} placeholder="Today, Tomorrow, Dec 10…" disabled={busy} />
          </Field>
          <Field label="Description">
            <textarea rows={3} value={form.description} onChange={set('description')} disabled={busy} />
          </Field>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
          <SubmitButton busy={busy} label={initial ? 'Save changes' : 'Create task'} />
        </div>
      </form>
    </Modal>
  );
}

export function TaskDetailsModal({ task, projects, onClose, onChanged, notify }: {
  task: Task; projects: Project[]; onClose: () => void; onChanged: (t: Task) => void; notify: Notify;
}) {
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const project = projects.find((p) => p.id === task.project_id);

  const loadSubs = useCallback(async () => {
    setLoading(true); setError('');
    try { setSubtasks(await api.listSubtasks(task.id)); }
    catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, [task.id]);

  useEffect(() => { void loadSubs(); }, [loadSubs]);

  const toggleSub = async (s: Subtask) => {
    try {
      const updated = await api.updateSubtask(s.id, { title: s.title, done: !s.done });
      setSubtasks((xs) => xs.map((x) => (x.id === s.id ? updated : x)));
      notify(updated.done ? 'Subtask completed.' : 'Subtask reopened.');
    } catch (e) { notify(toastText(e)); }
  };

  const addSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setAdding(true);
    try {
      const created = await api.createSubtask(task.id, newTitle.trim());
      setSubtasks((xs) => [...xs, created]); setNewTitle(''); notify('Subtask added.');
    } catch (err) { notify(toastText(err)); } finally { setAdding(false); }
  };

  const removeSub = async (s: Subtask) => {
    try { await api.deleteSubtask(s.id); setSubtasks((xs) => xs.filter((x) => x.id !== s.id)); notify('Subtask deleted.'); }
    catch (e) { notify(toastText(e)); }
  };

  const moveStatus = async (status: string) => {
    try { const updated = await api.updateTask(task.id, { status }); onChanged(updated); notify(`Task moved to ${status}.`); }
    catch (e) { notify(toastText(e)); }
  };

  const doneCount = subtasks.filter((s) => s.done).length;

  return (
    <Modal title={`Task ${task.code}`} onClose={onClose} wide>
      <div className="detail-meta">
        <StatusPill value={task.status} /><StatusPill value={task.priority} />
        <span className="muted">Assignee: {task.assignee}</span>
        <span className="muted">Due: {task.due}</span>
        <span className="muted">Project: {project ? `${project.code} — ${project.name}` : 'None'}</span>
      </div>
      <h4 className="detail-title">{task.title}</h4>
      <p className="detail-body">{task.description || 'No description provided.'}</p>
      <div className="detail-actions">
        {TASK_STATUSES.filter((s) => s !== task.status).map((s) => (
          <button key={s} className="btn secondary small" onClick={() => void moveStatus(s)}>Move to {s}</button>
        ))}
      </div>
      <h4 className="section-sub">Subtasks ({doneCount}/{subtasks.length})</h4>
      {loading ? <Spinner label="Loading subtasks…" /> : error ? <ErrorBox message={error} onRetry={() => void loadSubs()} /> : subtasks.length === 0 ? (
        <p className="muted">No subtasks yet. Add the first one below.</p>
      ) : (
        <div className="subtask-list">
          {subtasks.map((s) => (
            <div className="subtask-row" key={s.id}>
              <button className={'task-check ' + (s.done ? 'checked' : '')} onClick={() => void toggleSub(s)} aria-label="Toggle subtask">
                {s.done ? <Check size={12} /> : null}
              </button>
              <span className={s.done ? 'strike' : ''}>{s.title}</span>
              <button className="icon-btn" onClick={() => void removeSub(s)} aria-label="Delete subtask"><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      )}
      <TaskCollab taskId={task.id} notify={notify} />
      <form onSubmit={addSub} className="form-inline" style={{ marginTop: 12 }}>
        <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="New subtask title" disabled={adding} aria-label="New subtask title" />
        <button type="submit" className="btn primary" disabled={adding || !newTitle.trim()}><Plus size={15} /> Add</button>
      </form>
    </Modal>
  );
}

function TaskCollab({ taskId, notify }: { taskId: number; notify: Notify }) {
  const [comments, setComments] = useState<ApiComment[]>([]);
  const [attachments, setAttachments] = useState<ApiAttachment[]>([]);
  const [deps, setDeps] = useState<ApiDependency[]>([]);
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [commentText, setCommentText] = useState('');
  const [attName, setAttName] = useState('');
  const [attUrl, setAttUrl] = useState('');
  const [depId, setDepId] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [cs, as, ds, ts] = await Promise.all([
        api.listComments(taskId).catch(() => []),
        api.listAttachments(taskId).catch(() => []),
        api.listDependencies(taskId).catch(() => []),
        api.listTasks().catch(() => []),
      ]);
      setComments(Array.isArray(cs) ? cs : []);
      setAttachments(Array.isArray(as) ? as : []);
      setDeps(Array.isArray(ds) ? ds : []);
      setAllTasks(Array.isArray(ts) ? ts : []);
    } catch { /* keep previous */ }
  }, [taskId]);

  useEffect(() => { void load(); }, [load]);

  const addComment = async () => {
    if (!commentText.trim()) return;
    setBusy(true);
    try { await api.createComment(taskId, { body: commentText.trim() }); setCommentText(''); await load(); notify('Comment posted.'); }
    catch (e) { notify(toastText(e)); } finally { setBusy(false); }
  };

  const addAttachment = async () => {
    if (!attName.trim()) return;
    setBusy(true);
    try { await api.createAttachment(taskId, { name: attName.trim(), url: attUrl.trim() }); setAttName(''); setAttUrl(''); await load(); notify('Attachment added.'); }
    catch (e) { notify(toastText(e)); } finally { setBusy(false); }
  };

  const addDep = async () => {
    const target = Number(depId);
    if (!target) return;
    setBusy(true);
    try { await api.createDependency(taskId, target); setDepId(''); await load(); notify('Dependency added.'); }
    catch (e) { notify(toastText(e)); } finally { setBusy(false); }
  };

  return (
    <>
      <h4 className="section-sub">Comments ({comments.length})</h4>
      {comments.length === 0 ? <p className="muted">No comments yet.</p> : comments.map((c) => (
        <div key={c.id} className="comment-row">
          <div><b>{c.author}</b> <span className="muted">{c.created}</span>
            <p style={{ margin: '4px 0 0' }}>{c.body}</p></div>
          <button className="icon-btn" onClick={() => void (async () => { try { await api.deleteComment(c.id); await load(); } catch (e) { notify(toastText(e)); } })()} aria-label="Delete comment"><Trash2 size={13} /></button>
        </div>
      ))}
      <form className="form-inline" style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); void addComment(); }}>
        <input value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder="Write a comment..." aria-label="Comment text" />
        <button type="submit" className="btn primary" disabled={busy || !commentText.trim()}><Plus size={14} /> Comment</button>
      </form>

      <h4 className="section-sub">Attachments ({attachments.length})</h4>
      {attachments.length === 0 ? <p className="muted">No attachments. Link a file URL or add a named note.</p> : attachments.map((a) => (
        <div key={a.id} className="tool-row">
          <span><b>{a.name}</b><small> {a.url || `${a.size} bytes`}</small></span>
          <span className="row-actions">
            {a.url && <a className="btn secondary small" href={a.url} target="_blank" rel="noreferrer">Open</a>}
            <button className="btn danger small" onClick={() => void (async () => { try { await api.deleteAttachment(a.id); await load(); } catch (e) { notify(toastText(e)); } })()} aria-label="Delete attachment"><Trash2 size={12} /></button>
          </span>
        </div>
      ))}
      <div className="form-inline" style={{ marginTop: 8 }}>
        <input value={attName} onChange={(e) => setAttName(e.target.value)} placeholder="Attachment name..." aria-label="Attachment name" />
        <input value={attUrl} onChange={(e) => setAttUrl(e.target.value)} placeholder="URL (optional)" aria-label="Attachment URL" />
        <button className="btn secondary small" onClick={() => void addAttachment()} disabled={busy || !attName.trim()}><Plus size={13} /> Attach</button>
      </div>

      <h4 className="section-sub">Dependencies ({deps.length})</h4>
      {deps.length === 0 ? <p className="muted">This task depends on nothing yet.</p> : deps.map((d) => (
        <div key={d.id} className="tool-row">
          <span>Blocked by <b>{d.code}</b> — {d.title} <StatusPill value={d.status} /></span>
          <button className="btn danger small" onClick={() => void (async () => { try { await api.deleteDependency(d.id); await load(); } catch (e) { notify(toastText(e)); } })()} aria-label="Remove dependency"><Trash2 size={12} /></button>
        </div>
      ))}
      <div className="form-inline" style={{ marginTop: 8 }}>
        <select value={depId} onChange={(e) => setDepId(e.target.value)} aria-label="Depends on task">
          <option value="">Depends on...</option>
          {allTasks.filter((t) => t.id !== taskId).map((t) => <option key={t.id} value={t.id}>{t.code} — {t.title}</option>)}
        </select>
        <button className="btn secondary small" onClick={() => void addDep()} disabled={busy || !depId}><Plus size={13} /> Add dependency</button>
      </div>
    </>
  );
}

function CalendarView({ tasks, onOpen }: { tasks: Task[]; onOpen: (t: Task) => void }) {
  const groups = new Map<string, Task[]>();
  for (const t of tasks) {
    const key = t.due || 'Unscheduled';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }
  const keys = [...groups.keys()].sort((a, b) => {
    if (a === 'Unscheduled') return 1;
    if (b === 'Unscheduled') return -1;
    return a.localeCompare(b);
  });
  return (
    <div className="calendar-grid">
      {keys.map((k) => (
        <div key={k} className="calendar-col">
          <div className="kanban-head"><b>{k}</b><span className="muted">{groups.get(k)!.length}</span></div>
          {groups.get(k)!.map((t) => (
            <button key={t.id} type="button" className="kanban-card" onClick={() => onOpen(t)}>
              <b>{t.title}</b>
              <small>{t.code}</small>
              <span className="kanban-foot"><StatusPill value={t.status} /><StatusPill value={t.priority} /></span>
            </button>
          ))}
        </div>
      ))}
      {tasks.length === 0 && <p className="muted">No tasks to schedule.</p>}
    </div>
  );
}

function TimelineView({ tasks, onOpen }: { tasks: Task[]; onOpen: (t: Task) => void }) {
  const sorted = [...tasks].sort((a, b) => (a.start_date || a.due || '').localeCompare(b.start_date || b.due || ''));
  return (
    <div className="timeline">
      {sorted.map((t) => (
        <button key={t.id} type="button" className="timeline-row" onClick={() => onOpen(t)}>
          <span className="timeline-when">{t.start_date ? `${t.start_date} → ` : ''}{t.due}</span>
          <span className="timeline-title"><b>{t.title}</b><small>{t.code} · {t.assignee}</small></span>
          <StatusPill value={t.status} />
          <StatusPill value={t.priority} />
        </button>
      ))}
      {sorted.length === 0 && <p className="muted">No tasks on the timeline.</p>}
    </div>
  );
}
export function TasksPage({ notify, bump, refreshKey }: { notify: Notify; bump: () => void; refreshKey: number }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [view, setView] = useState<'list' | 'board' | 'calendar' | 'timeline'>('list');
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [details, setDetails] = useState<Task | null>(null);
  const [filterStatus, setFilterStatus] = useState('All');
  const [filterPriority, setFilterPriority] = useState('All');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [ts, ps] = await Promise.all([api.listTasks(), api.listProjects()]);
      setTasks(ts); setProjects(ps);
    } catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const applyTask = (t: Task) => setTasks((ts) => ts.map((x) => (x.id === t.id ? t : x)));

  const changeStatus = async (t: Task, status: string) => {
    try { const updated = await api.updateTask(t.id, { status }); applyTask(updated); notify('Task updated.'); bump(); }
    catch (e) { notify(toastText(e)); }
  };

  const remove = async (t: Task) => {
    if (!window.confirm(`Delete task "${t.title}" (${t.code})?`)) return;
    try { await api.deleteTask(t.id); setTasks((ts) => ts.filter((x) => x.id !== t.id)); notify('Task deleted.'); bump(); }
    catch (e) { notify(toastText(e)); }
  };

  const filtered = tasks.filter((t) =>
    (filterStatus === 'All' || t.status === filterStatus) &&
    (filterPriority === 'All' || t.priority === filterPriority) &&
    (query.trim() === '' || t.title.toLowerCase().includes(query.toLowerCase()) || t.code.toLowerCase().includes(query.toLowerCase())));

  return (
    <>
      <PageHead eyebrow="PERSONAL WORK" title="My Tasks" desc="Track priorities and keep your work moving."
        action={
          <div className="head-actions">
            <div className="segmented" role="tablist" aria-label="Task view">
              <button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}>List</button>
              <button className={view === 'board' ? 'active' : ''} onClick={() => setView('board')}>Board</button>
              <button className={view === 'calendar' ? 'active' : ''} onClick={() => setView('calendar')}>Calendar</button>
              <button className={view === 'timeline' ? 'active' : ''} onClick={() => setView('timeline')}>Timeline</button>
            </div>
            <button className="btn primary" onClick={() => setShowCreate(true)}><Plus size={16} /> New task</button>
          </div>
        } />
      {loading ? <Spinner label="Loading tasks…" /> : error ? <ErrorBox message={error} onRetry={() => void load()} /> : (
        <Card>
          <div className="toolbar-row">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tasks by title or code…" aria-label="Search tasks" />
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} aria-label="Filter by status">
              <option>All</option>{TASK_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
            <select value={filterPriority} onChange={(e) => setFilterPriority(e.target.value)} aria-label="Filter by priority">
              <option>All</option>{PRIORITIES.map((s) => <option key={s}>{s}</option>)}
            </select>
            <span className="muted">{filtered.length} shown</span>
          </div>
          {filtered.length === 0 ? (
            <EmptyState icon={<CheckSquare size={20} />} title="No tasks match" desc="Try a different filter, or create a new task."
              action={<button className="btn primary small" onClick={() => setShowCreate(true)}><Plus size={14} /> New task</button>} />
          ) : view === 'calendar' ? (
            <CalendarView tasks={filtered} onOpen={(t) => setDetails(t)} />
          ) : view === 'timeline' ? (
            <TimelineView tasks={filtered} onOpen={(t) => setDetails(t)} />
          ) : view === 'list' ? (
            <div className="table-wrap"><table>
              <thead><tr><th>Task</th><th>Status</th><th>Priority</th><th>Assignee</th><th>Due</th><th>Actions</th></tr></thead>
              <tbody>
                {filtered.map((t) => (
                  <tr key={t.id}>
                    <td><button className="link-btn" onClick={() => setDetails(t)}><b>{t.title}</b></button><small>{t.code}</small></td>
                    <td><select value={t.status} onChange={(e) => void changeStatus(t, e.target.value)} aria-label="Task status">
                      {TASK_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></td>
                    <td><StatusPill value={t.priority} /></td>
                    <td>{t.assignee}</td><td>{t.due}</td>
                    <td><div className="row-actions">
                      <button className="btn secondary small" onClick={() => setDetails(t)}>Details</button>
                      <button className="btn secondary small" onClick={() => setEditing(t)}>Edit</button>
                      <button className="btn danger small" onClick={() => void remove(t)} aria-label="Delete task"><Trash2 size={14} /></button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          ) : (
            <div className="kanban">
              {TASK_STATUSES.map((status) => {
                const col = filtered.filter((t) => t.status === status);
                return (
                  <div className="kanban-col" key={status}>
                    <div className="kanban-head"><b>{status}</b><span className="muted">{col.length}</span></div>
                    {col.length === 0 ? <p className="muted kanban-empty">No tasks</p> : col.map((t) => (
                      <button key={t.id} type="button" className="kanban-card" onClick={() => setDetails(t)}>
                        <b>{t.title}</b>
                        <small>{t.code} · {t.due}</small>
                        <span className="kanban-foot"><StatusPill value={t.priority} /><span className="muted">{t.assignee}</span></span>
                      </button>
                    ))}
                    <button className="btn secondary small kanban-add" onClick={() => setShowCreate(true)}><Plus size={13} /> Add</button>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}
      {showCreate && (
        <TaskFormModal projects={projects} existingCodes={tasks.map((t) => t.code)} onClose={() => setShowCreate(false)}
          onSave={async (data) => { const created = await api.createTask({ ...data, parent_id: null }); setTasks((ts) => [created, ...ts]); notify('Task created.'); bump(); }} />
      )}
      {editing && (
        <TaskFormModal initial={editing} projects={projects} existingCodes={tasks.map((t) => t.code)} onClose={() => setEditing(null)}
          onSave={async (data) => { const updated = await api.updateTask(editing.id, data); applyTask(updated); notify('Task updated.'); bump(); }} />
      )}
      {details && (
        <TaskDetailsModal task={details} projects={projects} onClose={() => setDetails(null)} notify={notify}
          onChanged={(t) => { applyTask(t); setDetails(t); bump(); }} />
      )}
    </>
  );
}
