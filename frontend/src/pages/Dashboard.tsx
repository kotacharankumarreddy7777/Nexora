import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity, ArrowUpRight, BarChart3, Bug, Check, CheckSquare, Folder, FolderOpen,
  GitBranch, GitCommit, Plus, ShieldCheck, BriefcaseBusiness, BookOpen, Code2,
} from 'lucide-react';
import { api } from '../api/client';
import type { Project, Task, ActivityItem, Overview } from '../types';
import { PageHead, Card, Stat, StatusPill, ProgressBar, Spinner, ErrorBox, EmptyState, toastText } from '../components/ui';
import type { Notify } from './types';

const IST_TIME_ZONE = 'Asia/Kolkata';

function istNow(): { eyebrow: string; greeting: string; clock: string } {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true,
  }).formatToParts(now);
  const get = (type: string) => parts.find((x) => x.type === type)?.value || '';
  const weekday = get('weekday');
  const day = get('day');
  const month = get('month');
  const year = get('year');
  const hour = Number(get('hour'));
  const minute = get('minute');
  const dayPeriod = get('dayPeriod').toUpperCase();
  const hour24 = (hour % 12) + (dayPeriod === 'PM' ? 12 : 0);
  const greeting = hour24 < 12 ? 'Good morning' : hour24 < 17 ? 'Good afternoon' : hour24 < 22 ? 'Good evening' : 'Good night';
  return {
    eyebrow: `${weekday}, ${day} ${month} ${year} · IST ${hour}:${minute} ${dayPeriod}`.toUpperCase(),
    greeting,
    clock: `${hour}:${minute} ${dayPeriod} IST`,
  };
}

export function Dashboard({ notify, bump, refreshKey }: { notify: Notify; bump: () => void; refreshKey: number }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const [nowTick, setNowTick] = useState(() => new Date());
  useEffect(() => { const id = window.setInterval(() => setNowTick(new Date()), 30000); return () => window.clearInterval(id); }, []);
  void nowTick;
  const ist = istNow();

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [ps, ts, ov, ac] = await Promise.all([api.listProjects(), api.listTasks(), api.overview(), api.listActivity()]);
      setProjects(ps); setTasks(ts); setOverview(ov); setActivity(ac.slice(0, 5));
    } catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const toggleDone = async (t: Task) => {
    try {
      const updated = await api.updateTask(t.id, { status: t.status === 'Done' ? 'Todo' : 'Done' });
      setTasks((ts) => ts.map((x) => (x.id === t.id ? updated : x)));
      notify(updated.status === 'Done' ? 'Task completed.' : 'Task reopened.');
      bump();
    } catch (e) { notify(toastText(e)); }
  };

  if (loading) return <Spinner label="Loading dashboard…" />;
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />;

  const openTasks = tasks.filter((t) => t.status !== 'Done').length;
  const doneTasks = tasks.filter((t) => t.status === 'Done').length;

  return (
    <>
      <PageHead eyebrow={ist.eyebrow} title={ist.greeting} desc="Here is what is happening across your workspace."
        action={<button className="btn primary" onClick={() => navigate('/projects')}><Plus size={16} /> New project</button>} />
      <div className="stats-grid">
        <Stat label="Active projects" value={String(overview?.projects ?? projects.length)} meta="Across your workspace" icon={<BriefcaseBusiness />} />
        <Stat label="Open tasks" value={String(overview?.open_tasks ?? openTasks)} meta="Needs your attention" icon={<CheckSquare />} />
        <Stat label="Completed" value={String(overview?.done_tasks ?? doneTasks)} meta="Tasks finished" icon={<Check />} />
        <Stat label="Workspace health" value="Good" meta="No critical blockers" icon={<ShieldCheck />} green />
      </div>
      <div className="dashboard-grid">
        <Card>
          <div className="card-head">
            <div><h3>Projects</h3><p>Your active development projects</p></div>
            <Link to="/projects" className="text-link">View all <ArrowUpRight size={14} /></Link>
          </div>
          {projects.length === 0 ? (
            <EmptyState icon={<FolderOpen size={20} />} title="No projects yet" desc="Create your first project to start tracking work."
              action={<button className="btn primary small" onClick={() => navigate('/projects')}><Plus size={14} /> Create project</button>} />
          ) : (
            <div className="project-list">
              {projects.slice(0, 4).map((p, i) => (
                <div className="project-row" key={p.id}>
                  <div className={'project-symbol symbol-' + (i % 3)}><Folder size={18} /></div>
                  <div className="project-info">
                    <b>{p.name}</b>
                    <small>{p.code} · {p.status}</small>
                    <ProgressBar value={p.progress} />
                  </div>
                  <strong>{p.progress}%</strong>
                  <button className="icon-btn" title="Open project" aria-label={`Open ${p.name}`} onClick={() => navigate(`/projects/${p.id}/overview`)}><ArrowUpRight size={15} /></button>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card>
          <div className="card-head">
            <div><h3>My tasks</h3><p>Latest assigned work</p></div>
            <Link to="/tasks" className="text-link">View tasks <ArrowUpRight size={14} /></Link>
          </div>
          {tasks.length === 0 ? (
            <EmptyState icon={<CheckSquare size={20} />} title="No tasks yet" desc="Add a task from the Tasks page."
              action={<button className="btn primary small" onClick={() => navigate('/tasks')}><Plus size={14} /> Add task</button>} />
          ) : (
            <div className="task-list">
              {tasks.slice(0, 4).map((t) => (
                <div className="task-row" key={t.id}>
                  <button className={'task-check ' + (t.status === 'Done' ? 'checked' : '')} onClick={() => void toggleDone(t)} aria-label={t.status === 'Done' ? 'Reopen task' : 'Complete task'}>
                    {t.status === 'Done' && <Check size={12} />}
                  </button>
                  <div className="task-info">
                    <b className={t.status === 'Done' ? 'strike' : ''}>{t.title}</b>
                    <small>{t.code} · {t.due}</small>
                  </div>
                  <StatusPill value={t.status} />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
      <div className="lower-grid">
        <Card>
          <div className="card-head">
            <div><h3>Development activity</h3><p>Latest workspace events</p></div>
            <Activity size={17} className="muted" />
          </div>
          {activity.length === 0 ? (
            <div className="activity-empty">
              <div className="empty-icon"><GitCommit size={21} /></div>
              <b>Activity will appear here</b>
              <span>Create a project or task and events will be recorded automatically.</span>
            </div>
          ) : (
            <div className="activity-list">
              {activity.map((a) => (
                <div className="activity-row" key={a.id}>
                  <span className="activity-dot" />
                  <div><b>{a.text}</b><small>{a.created}</small></div>
                  <StatusPill value={a.kind} />
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card>
          <div className="card-head"><div><h3>Quick access</h3><p>Continue where you left off</p></div></div>
          <div className="quick-grid">
            <Link to="/code"><Code2 /><b>Open in VS Code</b><small>Launch the original VS Code app</small></Link>
            <Link to="/repository"><GitBranch /><b>Repository</b><small>Manage source control</small></Link>
            <Link to="/docs"><BookOpen /><b>Documentation</b><small>Project notes and specs</small></Link>
            <Link to="/analytics"><BarChart3 /><b>Analytics</b><small>Project progress</small></Link>
          </div>
        </Card>
      </div>
    </>
  );
}
