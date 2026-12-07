import { enqueue, isOnline } from '../pwa/offlineQueue';
const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || '/api';

export type ApiProject = { id: number; code: string; name: string; description: string; status: string; progress: number; archived?: number; template?: string; owner?: string };
export type ApiTask = { id: number; code: string; title: string; description: string; status: string; priority: string; assignee: string; due: string; project_id: number | null; parent_id: number | null; module_id?: number | null; milestone_id?: number | null; start_date?: string };
export type ApiSubtask = { id: number; title: string; done: number; task_id: number };
export type ApiBranch = { id: number; name: string; from_branch: string; ahead: number; behind: number; is_default: number; last_commit: string };
export type ApiPullRequest = { id: number; number: number; title: string; head_branch: string; base_branch: string; status: string; author: string; description: string; checks: string };
export type ApiIssue = { id: number; code: string; title: string; kind: string; status: string; priority: string; assignee: string; description: string; labels: string };
export type ApiDoc = { id: number; title: string; category: string; content: string; updated: string; author?: string; project_id?: number | null };
export type ApiDiscussion = { id: number; title: string; body: string; author: string; replies: number; pinned: number };
export type ApiNotification = { id: number; title: string; body: string; kind: string; is_read: number; created: string };
export type ApiActivity = { id: number; text: string; kind: string; created: string; actor?: string };
export type ApiUser = { id: number; username: string; email: string; display_name: string; role: string; created: string };
export type AuthResult = { token: string; user: ApiUser };
export type ApiMember = { id: number; user_id: number; project_id: number; role: string };
export type ApiInvitation = { id: number; email: string; project_id: number | null; role: string; token: string; status: string; invited_by: string; created: string };
export type ApiModule = { id: number; project_id: number; name: string; description: string; owner: string };
export type ApiMilestone = { id: number; project_id: number; name: string; due: string; status: string };
export type ApiComment = { id: number; task_id: number; author: string; body: string; created: string };
export type ApiAttachment = { id: number; task_id: number; name: string; url: string; size: number; created: string; content_preview?: string };
export type ApiDependency = { id: number; depends_on_id: number; code: string; title: string; status: string };
export type ApiAnnouncement = { id: number; title: string; body: string; author: string; created: string };
export type ProjectHealth = { project_id: number; score: number; label: string; tasks: number; done: number; overdue_today: number; modules: number; milestones: number };
export type Contributions = { user: ApiUser; tasks_assigned: number; tasks_done: number; comments: number; issues_assigned: number; projects_owned: number; memberships: number };export type ApiOverview = { projects: number; tasks: number; open_tasks: number; done_tasks: number; issues_open: number; pull_requests_open: number; notifications_unread: number; branches: number };

export type OtpRequestResult = { ok: boolean; message: string; via?: string };
export type OtpVerifyResult = { token: string; user: ApiUser; created_account: boolean };
export type GoogleVerifyResult = { token: string; user: ApiUser; created_account: boolean };

export type AiStatus = { configured: boolean; provider: string; model: string; authenticated?: boolean };
export type AiChatResult = { conversation_id: string; provider: string; model: string; content: string };
export type AiHistoryMessage = { role: string; content: string; created?: string };
export type AiHistoryResult = { conversation_id: string; title?: string; messages: AiHistoryMessage[] };
export type MailStatus = { smtp_configured: boolean; resend_configured: boolean; brevo_configured: boolean; preferred?: string | null; from: string };

const TOKEN_KEY = 'nexora-auth-token';
export function getAuthToken(): string {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}
export function setAuthToken(token: string): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage unavailable */ }
}
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      headers: { 'Content-Type': 'application/json', ...(getAuthToken() ? { Authorization: 'Bearer ' + getAuthToken() } : {}), ...(init?.headers || {}) },
      ...init,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the backend. Is it running on port 8000?');
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (Array.isArray(data?.detail)) msg = data.detail.map((d: { msg?: string }) => d.msg || 'Invalid input').join('; ');
      else if (typeof data?.detail === 'string') msg = data.detail;
    } catch { /* keep default message */ }
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}


// Writes: when offline, queue the operation for background sync instead of failing.
async function write<T>(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  if (!isOnline()) {
    enqueue({ method, path, body, label: method + ' ' + path });
    throw new ApiError(0, 'You are offline. Change queued and will sync when you reconnect.');
  }
  return req<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}

const post = <T,>(p: string, b: unknown) => write<T>('POST', p, b);
const patch = <T,>(p: string, b: unknown) => write<T>('PATCH', p, b);
const del = <T,>(p: string) => write<T>('DELETE', p);

export const api = {
  health: () => req<{ status: string; service: string }>('/health'),
  overview: () => req<ApiOverview>('/overview'),
  listProjects: () => req<ApiProject[]>('/projects'),
  getProject: (id: number) => req<ApiProject>(`/projects/${id}`),
  createProject: (b: Omit<ApiProject, 'id'>) => post<ApiProject>('/projects', b),
  updateProject: (id: number, b: Partial<Omit<ApiProject, 'id'>>) => patch<ApiProject>(`/projects/${id}`, b),
  deleteProject: (id: number) => del<{ deleted: number }>(`/projects/${id}`),
  listTasks: (projectId?: number) => req<ApiTask[]>(projectId ? `/tasks?project_id=${projectId}` : '/tasks'),
  getTask: (id: number) => req<ApiTask>(`/tasks/${id}`),
  createTask: (b: Omit<ApiTask, 'id'>) => post<ApiTask>('/tasks', b),
  updateTask: (id: number, b: Partial<Omit<ApiTask, 'id'>>) => patch<ApiTask>(`/tasks/${id}`, b),
  deleteTask: (id: number) => del<{ deleted: number }>(`/tasks/${id}`),
  listSubtasks: (taskId: number) => req<ApiSubtask[]>(`/tasks/${taskId}/subtasks`),
  createSubtask: (taskId: number, title: string) => post<ApiSubtask>(`/tasks/${taskId}/subtasks`, { title, done: false }),
  updateSubtask: (id: number, b: { title: string; done: boolean }) => patch<ApiSubtask>(`/subtasks/${id}`, b),
  deleteSubtask: (id: number) => del<{ deleted: number }>(`/subtasks/${id}`),
  listBranches: () => req<ApiBranch[]>('/branches'),
  createBranch: (b: Omit<ApiBranch, 'id' | 'is_default'>) => post<ApiBranch>('/branches', b),
  deleteBranch: (id: number) => del<{ deleted: number }>(`/branches/${id}`),
  listPullRequests: () => req<ApiPullRequest[]>('/pull-requests'),
  createPullRequest: (b: Omit<ApiPullRequest, 'id' | 'number'>) => post<ApiPullRequest>('/pull-requests', b),
  updatePullRequest: (id: number, b: Partial<{ title: string; status: string }>) => patch<ApiPullRequest>(`/pull-requests/${id}`, b),
  deletePullRequest: (id: number) => del<{ deleted: number }>(`/pull-requests/${id}`),
  listIssues: () => req<ApiIssue[]>('/issues'),
  createIssue: (b: Omit<ApiIssue, 'id'>) => post<ApiIssue>('/issues', b),
  updateIssue: (id: number, b: Partial<Omit<ApiIssue, 'id'>>) => patch<ApiIssue>(`/issues/${id}`, b),
  deleteIssue: (id: number) => del<{ deleted: number }>(`/issues/${id}`),
  listDocs: () => req<ApiDoc[]>('/docs'),
  createDoc: (b: Omit<ApiDoc, 'id' | 'updated'>) => post<ApiDoc>('/docs', b),
  updateDoc: (id: number, b: Omit<ApiDoc, 'id' | 'updated'>) => patch<ApiDoc>(`/docs/${id}`, b),
  deleteDoc: (id: number) => del<{ deleted: number }>(`/docs/${id}`),
  listDiscussions: () => req<ApiDiscussion[]>('/discussions'),
  createDiscussion: (b: { title: string; body: string; author: string; pinned: boolean }) => post<ApiDiscussion>('/discussions', b),
  replyDiscussion: (id: number) => req<ApiDiscussion>(`/discussions/${id}/reply`, { method: 'POST' }),
  deleteDiscussion: (id: number) => del<{ deleted: number }>(`/discussions/${id}`),
  listNotifications: () => req<ApiNotification[]>('/notifications'),
  readAllNotifications: () => post<{ ok: boolean }>('/notifications/read-all', {}),
  readNotification: (id: number) => req<ApiNotification>(`/notifications/${id}/read`, { method: 'POST' }),
  deleteNotification: (id: number) => del<{ deleted: number }>(`/notifications/${id}`),
  listActivity: () => req<ApiActivity[]>('/activity'),
  register: (b: { username: string; email: string; display_name?: string; password: string; role?: string }) => post<AuthResult>('/auth/register', b),
  login: (b: { username: string; password: string }) => post<AuthResult>('/auth/login', b),
  logout: () => req<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  me: () => req<ApiUser>('/auth/me'),
  otpRequest: (email: string) => post<OtpRequestResult>('/auth/otp/request', { email }),
  otpVerify: (email: string, code: string) => post<OtpVerifyResult>('/auth/otp/verify', { email, code }),
  mailStatus: () => req<MailStatus>('/auth/mail-status'),
  aiStatus: () => req<AiStatus>('/ai/status'),
  aiChat: (b: { message: string; conversation_id?: string; page?: string }) => post<AiChatResult>('/ai/chat', b),
  aiHistory: (conversation_id: string) => post<AiHistoryResult>('/ai/history', { conversation_id }),
  aiConversations: () => req<{ conversation_id: string; title: string; updated: string }[]>('/ai/conversations'),
  googleLogin: (id_token: string) => post<GoogleVerifyResult>('/auth/google', { id_token }),
  googleStatus: () => req<{ configured: boolean; client_id: string }>('/auth/google/status'),
  listUsers: () => req<ApiUser[]>('/users'),
  getUser: (id: number) => req<ApiUser>(`/users/${id}`),
  updateUser: (id: number, b: { username: string; email: string; password: string; role: string; display_name?: string }) => patch<ApiUser>(`/users/${id}`, b),
  deleteUser: (id: number) => del<{ deleted: number }>(`/users/${id}`),
  userContributions: (id: number) => req<Contributions>(`/users/${id}/contributions`),
  listMembers: (projectId: number) => req<ApiMember[]>(`/projects/${projectId}/members`),
  addMember: (projectId: number, b: { user_id: number; role: string }) => post<ApiMember>(`/projects/${projectId}/members`, b),
  removeMember: (projectId: number, memberId: number) => del<{ deleted: number }>(`/projects/${projectId}/members/${memberId}`),
  listInvitations: () => req<ApiInvitation[]>('/invitations'),
  createInvitation: (b: { email: string; project_id?: number | null; role: string }) => post<ApiInvitation>('/invitations', b),
  acceptInvitation: (token: string, b: { username: string; password: string; display_name?: string }) => post<AuthResult>(`/invitations/${token}/accept`, b),
  revokeInvitation: (id: number) => req<ApiInvitation>(`/invitations/${id}/revoke`, { method: 'POST' }),
  projectHealth: (projectId: number) => req<ProjectHealth>(`/projects/${projectId}/health`),
  duplicateProject: (projectId: number, template = 'Blank') => post<ApiProject>(`/projects/${projectId}/duplicate`, { template }),
  archiveProject: (projectId: number) => req<ApiProject>(`/projects/${projectId}/archive`, { method: 'POST' }),
  listModules: (projectId: number) => req<ApiModule[]>(`/projects/${projectId}/modules`),
  createModule: (projectId: number, b: { name: string; description?: string; owner?: string }) => post<ApiModule>(`/projects/${projectId}/modules`, b),
  deleteModule: (id: number) => del<{ deleted: number }>(`/modules/${id}`),
  listMilestones: (projectId: number) => req<ApiMilestone[]>(`/projects/${projectId}/milestones`),
  createMilestone: (projectId: number, b: { name: string; due?: string; status?: string }) => post<ApiMilestone>(`/projects/${projectId}/milestones`, b),
  updateMilestone: (id: number, b: { name: string; due?: string; status?: string }) => patch<ApiMilestone>(`/milestones/${id}`, b),
  deleteMilestone: (id: number) => del<{ deleted: number }>(`/milestones/${id}`),
  listComments: (taskId: number) => req<ApiComment[]>(`/tasks/${taskId}/comments`),
  createComment: (taskId: number, b: { body: string; author?: string }) => post<ApiComment>(`/tasks/${taskId}/comments`, b),
  deleteComment: (id: number) => del<{ deleted: number }>(`/comments/${id}`),
  listAttachments: (taskId: number) => req<ApiAttachment[]>(`/tasks/${taskId}/attachments`),
  createAttachment: (taskId: number, b: { name: string; content?: string; url?: string }) => post<ApiAttachment>(`/tasks/${taskId}/attachments`, b),
  deleteAttachment: (id: number) => del<{ deleted: number }>(`/attachments/${id}`),
  listDependencies: (taskId: number) => req<ApiDependency[]>(`/tasks/${taskId}/dependencies`),
  createDependency: (taskId: number, dependsOnId: number) => post<{ id: number; task_id: number; depends_on_id: number }>(`/tasks/${taskId}/dependencies`, { depends_on_id: dependsOnId }),
  deleteDependency: (id: number) => del<{ deleted: number }>(`/dependencies/${id}`),
  listAnnouncements: () => req<ApiAnnouncement[]>('/announcements'),
  createAnnouncement: (b: { title: string; body?: string; author?: string }) => post<ApiAnnouncement>('/announcements', b),
};
