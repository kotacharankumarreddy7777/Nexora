import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, ArrowUpRight, BarChart3, Bell, BookOpen, BriefcaseBusiness, Bug, Check,
  CheckSquare, ChevronDown, ChevronRight, Code2, GitBranch, GitPullRequest, LayoutDashboard,
  Menu, MessageSquare, MoreHorizontal, Search, Settings, Users, X,
} from 'lucide-react';
import { api, getAuthToken, setAuthToken, type ApiUser } from './api/client';
import type { AppNotification } from './types';
import { toastText } from './components/ui';
import { NexoraLogo } from './components/Brand';
import { usePwaSync } from './pwa/usePwaSync';
import { PwaStatusBar, InstallPrompt } from './pwa/PwaStatus';
import type { QueuedOp } from './pwa/offlineQueue';
import { Dashboard } from './pages/Dashboard';
import { Projects, ProjectOverview } from './pages/Projects';
import { TasksPage } from './pages/Tasks';
import { Repository, PullRequests } from './pages/Repository';
import { Issues } from './pages/Issues';
import { Docs, Discussions } from './pages/Docs';
import { Teams, ActivityPage, Analytics, SettingsPage, SearchPage } from './pages/Workspace';
import { VsCodeLauncher } from './pages/VsCodeLauncher';
import { CodeWorkspace } from './pages/CodeWorkspace';
import { LoginPage } from './pages/LoginPage';
import { FloatingAi } from './components/FloatingAi';

const NAV: { label: string; icon: React.ElementType; path: string }[] = [
  { label: 'Overview', icon: LayoutDashboard, path: '/' },
  { label: 'My Tasks', icon: CheckSquare, path: '/tasks' },
  { label: 'Projects', icon: BriefcaseBusiness, path: '/projects' },
  { label: 'Teams', icon: Users, path: '/teams' },
  { label: 'Code Workspace', icon: Code2, path: '/code' },
  { label: 'Repository', icon: GitBranch, path: '/repository' },
  { label: 'Pull Requests', icon: GitPullRequest, path: '/pull-requests' },
  { label: 'Issues & Bugs', icon: Bug, path: '/issues' },
  { label: 'Documentation', icon: BookOpen, path: '/docs' },
  { label: 'Discussions', icon: MessageSquare, path: '/discussions' },
  { label: 'Activity', icon: Activity, path: '/activity' },
  { label: 'Analytics', icon: BarChart3, path: '/analytics' },
  { label: 'Settings', icon: Settings, path: '/settings' },
];

async function sendQueued(op: QueuedOp): Promise<void> {
  const res = await fetch('/api' + op.path, {
    method: op.method,
    headers: { 'Content-Type': 'application/json' },
    body: op.body === undefined ? undefined : JSON.stringify(op.body),
  });
  if (!res.ok) throw new Error(`Sync failed (${res.status}) for ${op.path}`);
}

function App() {
  const [mobile, setMobile] = useState(false);
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [showNotifs, setShowNotifs] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState('');
  const [switchOpen, setSwitchOpen] = useState(false);
  const [switchProjects, setSwitchProjects] = useState<{ id: number; code: string; name: string }[]>([]);
  const [switchLoading, setSwitchLoading] = useState(false);
  const [unread, setUnread] = useState(0);
  const [currentUser, setCurrentUser] = useState<ApiUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();
  const timer = useRef<number | undefined>(undefined);

  const notify = (s: string) => {
    setNotice(s);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(''), 3200);
  };

  const bump = () => setRefreshKey((k) => k + 1);

  const { state: pwa, runFlush, applyUpdate, refreshQueued } = usePwaSync(() => {
    bump();
    notify('Offline changes synced.');
  });

  const loadNotifs = async () => {
    setNotifLoading(true); setNotifError('');
    try {
      const list = await api.listNotifications();
      setNotifications(list);
      setUnread(list.filter((n) => !n.is_read).length);
    } catch (e) {
      setNotifError(toastText(e));
    } finally { setNotifLoading(false); }
  };

useEffect(() => {
    let alive = true;
    (async () => {
      if (!getAuthToken()) { if (alive) setAuthChecked(true); return; }
      try {
        const me = await api.me();
        if (alive) setCurrentUser(me);
      } catch {
        setAuthToken('');
        if (alive) setCurrentUser(null);
      } finally { if (alive) setAuthChecked(true); }
    })();
    return () => { alive = false; };
  }, [location.pathname]);
  useEffect(() => { setMobile(false); }, [location.pathname]);
  useEffect(() => { void loadNotifs(); }, [refreshKey, location.pathname]);

  // Auto-sync queued offline writes whenever we come back online.
  useEffect(() => {
    if (pwa.online && pwa.queued > 0) {
      void runFlush(sendQueued);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pwa.online]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        document.getElementById('global-search-input')?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const active = NAV.find((n) => location.pathname === n.path || (n.path !== '/' && location.pathname.startsWith(n.path)))?.label || 'Overview';

  const doSearch = () => {
    const q = search.trim();
    if (!q) return;
    navigate(`/search?q=${encodeURIComponent(q)}`);
  };

  const markAllRead = async () => {
    try { await api.readAllNotifications(); setNotifications((ns) => ns.map((n) => ({ ...n, is_read: 1 }))); setUnread(0); }
    catch (e) { notify(toastText(e)); }
  };

  const clearNotif = async (id: number) => {
    try { await api.deleteNotification(id); setNotifications((ns) => ns.filter((n) => n.id !== id)); setUnread((u) => Math.max(0, u - 1)); }
    catch (e) { notify(toastText(e)); }
  };

  if (!currentUser) {
    if (!authChecked) {
      return (<>
        <div className="login-shell">
          <div className="login-card" style={{ textAlign: 'center' }}>
            <NexoraLogo size={52} />
            <p className="muted" style={{ marginTop: 12 }}>Checking your session…</p>
          </div>
        </div>
        <FloatingAi notify={notify} pathname={location.pathname} />
        </>
      );
    }
      return (<>
        <Routes>
          <Route path="/login" element={<LoginPage notify={notify} onAuthed={(u) => setCurrentUser(u)} />} />
          <Route path="*" element={<LoginPage notify={notify} onAuthed={(u) => setCurrentUser(u)} />} />
        </Routes>
        <FloatingAi notify={notify} pathname={location.pathname} />
        </>
      );
  }
  return (
    <div className="app-shell">
      <div className={`mobile-shade ${mobile ? 'show' : ''}`} onClick={() => setMobile(false)} />
      <aside className={`sidebar ${mobile ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-icon"><NexoraLogo size={34} /></div>
          <div><b>NEXORA</b><small>One Workspace. Every Project.</small></div>
          <button className="icon-btn mobile-close" onClick={() => setMobile(false)} aria-label="Close menu"><X size={17} /></button>
        </div>
        <div className="project-switch-wrap">
          <button className="project-switch" aria-haspopup="listbox" aria-expanded={switchOpen} onClick={async () => {
            const next = !switchOpen;
            setSwitchOpen(next);
            if (next) {
              setSwitchLoading(true);
              try { const list = await api.listProjects(); setSwitchProjects(list.slice(0, 8)); } catch { setSwitchProjects([]); } finally { setSwitchLoading(false); }
            }
          }}>
            <span className="online-dot" />NEXORA · MD1106 Locator<ChevronDown size={15} className={switchOpen ? 'chev-open' : ''} />
          </button>
          {switchOpen && (
            <div className="project-dropdown" role="listbox" aria-label="Projects">
              {switchLoading ? <div className="project-dd-empty">Loading projects…</div>
                : switchProjects.length === 0 ? <div className="project-dd-empty">No projects yet. <button type="button" className="project-dd-link" onClick={() => { setSwitchOpen(false); navigate('/projects'); }}>Create one</button></div>
                : switchProjects.map((pr) => (
                  <button key={pr.id} type="button" role="option" aria-selected="false" className="project-dd-item" onClick={() => { setSwitchOpen(false); navigate(`/projects/${pr.id}/overview`); }}>
                    <span className="online-dot" />
                    <span className="project-dd-text"><b>{pr.code}</b><small>{pr.name}</small></span>
                    <ChevronRight size={13} />
                  </button>
                ))}
              <button type="button" className="project-dd-all" onClick={() => { setSwitchOpen(false); navigate('/projects'); }}>All projects</button>
            </div>
          )}
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {NAV.map(({ label, icon: Icon, path }) => (
            <NavLink key={path} to={path} end={path === '/'} className={({ isActive }) => 'nav-item ' + (isActive ? 'active' : '')}>
              <Icon size={17} /><span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="agent-status">
            <span className="status-dot" />
            <div><b>Local agent</b><small>127.0.0.1:4317</small></div>
            <button title="Open Code Workspace" aria-label="Open Code Workspace" onClick={() => navigate('/code')}><ArrowUpRight size={14} /></button>
          </div>
          <div className="profile">
            <div className="avatar">YO</div>
            <div><b>Workspace Owner</b><small>Administrator</small></div>
            <button className="icon-btn" title="Settings" aria-label="Settings" onClick={() => navigate('/settings')}><MoreHorizontal size={18} /></button>
          </div>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <button className="icon-btn mobile-menu" onClick={() => setMobile(true)} aria-label="Open menu"><Menu size={19} /></button>
          <div className="crumb"><span>Workspace</span><ChevronRight size={14} /><b>{active}</b></div>
          <div className="top-actions">
            <form className="global-search" onSubmit={(e) => { e.preventDefault(); doSearch(); }}>
              <Search size={15} />
              <input id="global-search-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search workspace..." aria-label="Search workspace" />
              <kbd>Ctrl K</kbd>
            </form>
            <div className="notif-wrap">
              <button className="icon-btn" onClick={() => { setShowNotifs((v) => !v); if (!showNotifs) void loadNotifs(); }} aria-label="Notifications">
                <Bell size={18} />
                {unread > 0 && <span className="notif-badge">{unread}</span>}
              </button>
              {showNotifs && (
                <div className="notif-panel">
                  <div className="notif-head">
                    <b>Notifications</b>
                    <button className="text-link btn-link" onClick={() => void markAllRead()}>Mark all read</button>
                  </div>
                  {notifLoading ? <div className="notif-empty">Loading…</div>
                    : notifError ? <div className="notif-empty">{notifError} <button className="btn secondary small" onClick={() => void loadNotifs()}>Retry</button></div>
                    : notifications.length === 0 ? <div className="notif-empty">No notifications yet.</div>
                    : notifications.slice(0, 8).map((n) => (
                      <div key={n.id} className={'notif-item ' + (n.is_read ? '' : 'unread')}>
                        <div>
                          <b>{n.title}</b>
                          {n.body && <small>{n.body}</small>}
                          <small className="muted">{n.created}</small>
                        </div>
                        <button className="icon-btn" onClick={() => void clearNotif(n.id)} aria-label="Dismiss notification"><X size={13} /></button>
                      </div>
                    ))}
                  <button className="btn secondary small notif-all" onClick={() => { setShowNotifs(false); navigate('/activity'); }}>View activity</button>
                </div>
              )}
            </div>
            <div className="avatar small">YO</div>
          </div>
        </header>
        <div className="page-wrap">
          <InstallPrompt />
          <PwaStatusBar state={pwa} onSyncNow={() => { void runFlush(sendQueued); void refreshQueued(); }} onApplyUpdate={applyUpdate} />
          <Routes>
            <Route path="/" element={<Dashboard notify={notify} bump={bump} refreshKey={refreshKey} />} />
            <Route path="/projects" element={<Projects notify={notify} bump={bump} refreshKey={refreshKey} />} />
            <Route path="/projects/:id/overview" element={<ProjectOverview notify={notify} bump={bump} />} />
            <Route path="/tasks" element={<TasksPage notify={notify} bump={bump} refreshKey={refreshKey} />} />
            <Route path="/teams" element={<Teams notify={notify} />} />
            <Route path="/code" element={<CodeWorkspace notify={notify} />} />
            <Route path="/vscode" element={<VsCodeLauncher notify={notify} />} />
            <Route path="/repository" element={<Repository notify={notify} bump={bump} />} />
            <Route path="/pull-requests" element={<PullRequests notify={notify} bump={bump} />} />
            <Route path="/issues" element={<Issues notify={notify} bump={bump} />} />
            <Route path="/docs" element={<Docs notify={notify} bump={bump} />} />
            <Route path="/discussions" element={<Discussions notify={notify} bump={bump} />} />
            <Route path="/activity" element={<ActivityPage notify={notify} />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/settings" element={<SettingsPage notify={notify} bump={bump} />} />
            <Route path="/search" element={<SearchPage notify={notify} />} />
            <Route path="*" element={<Dashboard notify={notify} bump={bump} refreshKey={refreshKey} />} />
          </Routes>
        </div>
      </main>
      <FloatingAi notify={notify} pathname={location.pathname} />
      {notice && <div className="toast" role="status"><Check size={16} />{notice}</div>}
    </div>
  );
}

export default App;
