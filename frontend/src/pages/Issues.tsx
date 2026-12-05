import React, { useCallback, useEffect, useState } from 'react';
import { Bug, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { Issue } from '../types';
import { ISSUE_KINDS, ISSUE_STATUSES, PRIORITIES } from '../types';
import { PageHead, Card, StatusPill, Spinner, ErrorBox, EmptyState, Field, Modal, SubmitButton, FormNotice, validateMin, toastText } from '../components/ui';
import type { Notify } from './types';

export function Issues({ notify, bump }: { notify: Notify; bump: () => void }) {
  const [issues, setIssues] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Issue | null>(null);
  const [filterKind, setFilterKind] = useState('All');
  const [filterStatus, setFilterStatus] = useState('All');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setIssues(await api.listIssues()); }
    catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const remove = async (i: Issue) => {
    if (!window.confirm(`Delete ${i.kind.toLowerCase()} "${i.title}" (${i.code})?`)) return;
    try { await api.deleteIssue(i.id); setIssues((xs) => xs.filter((x) => x.id !== i.id)); notify('Issue deleted.'); bump(); }
    catch (e) { notify(toastText(e)); }
  };

  const setStatus = async (i: Issue, status: string) => {
    try {
      const updated = await api.updateIssue(i.id, { status });
      setIssues((xs) => xs.map((x) => (x.id === i.id ? updated : x)));
      notify('Issue updated.'); bump();
    } catch (e) { notify(toastText(e)); }
  };

  const shown = issues.filter((i) =>
    (filterKind === 'All' || i.kind === filterKind) &&
    (filterStatus === 'All' || i.status === filterStatus) &&
    (query.trim() === '' || i.title.toLowerCase().includes(query.toLowerCase()) || i.code.toLowerCase().includes(query.toLowerCase())));

  return (
    <>
      <PageHead eyebrow="WORKSPACE" title="Issues & Bugs" desc="Track defects, feature requests and engineering blockers."
        action={<button className="btn primary" onClick={() => setShowCreate(true)}><Plus size={16} /> New issue</button>} />
      {loading ? <Spinner label="Loading issues…" /> : error ? <ErrorBox message={error} onRetry={() => void load()} /> : (
        <Card>
          <div className="toolbar-row">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search issues…" aria-label="Search issues" />
            <select value={filterKind} onChange={(e) => setFilterKind(e.target.value)} aria-label="Filter by kind">
              <option>All</option>{ISSUE_KINDS.map((k) => <option key={k}>{k}</option>)}
            </select>
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} aria-label="Filter by status">
              <option>All</option>{ISSUE_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
            <span className="muted">{shown.length} shown</span>
          </div>
          {shown.length === 0 ? (
            <EmptyState icon={<Bug size={20} />} title="No issues found" desc="Report a bug or feature request to get started."
              action={<button className="btn primary small" onClick={() => setShowCreate(true)}><Plus size={14} /> New issue</button>} />
          ) : (
            <div className="table-wrap"><table>
              <thead><tr><th>Code</th><th>Title</th><th>Kind</th><th>Status</th><th>Priority</th><th>Assignee</th><th>Actions</th></tr></thead>
              <tbody>{shown.map((i) => (
                <tr key={i.id}>
                  <td>{i.code}</td>
                  <td><b>{i.title}</b><small>{i.labels || i.description}</small></td>
                  <td><StatusPill value={i.kind === 'Bug' ? 'High' : i.kind} /></td>
                  <td><select value={i.status} onChange={(e) => void setStatus(i, e.target.value)} aria-label="Issue status">
                    {ISSUE_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></td>
                  <td><StatusPill value={i.priority} /></td>
                  <td>{i.assignee}</td>
                  <td><div className="row-actions">
                    <button className="btn secondary small" onClick={() => setEditing(i)}>Edit</button>
                    <button className="btn danger small" onClick={() => void remove(i)} aria-label="Delete issue"><Trash2 size={14} /></button>
                  </div></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      )}
      {(showCreate || editing) && (
        <IssueFormModal initial={editing || undefined} existingCodes={issues.map((i) => i.code)}
          onClose={() => { setShowCreate(false); setEditing(null); }}
          onSave={async (data) => {
            if (editing) {
              const updated = await api.updateIssue(editing.id, data);
              setIssues((xs) => xs.map((x) => (x.id === editing.id ? updated : x)));
              notify('Issue updated.');
            } else {
              const created = await api.createIssue(data);
              setIssues((xs) => [created, ...xs]);
              notify('Issue created.');
            }
            bump();
          }} />
      )}
    </>
  );
}

function IssueFormModal({ initial, existingCodes, onClose, onSave }: {
  initial?: Issue; existingCodes: string[]; onClose: () => void;
  onSave: (data: Omit<Issue, 'id'>) => Promise<void>;
}) {
  const [form, setForm] = useState({
    code: initial?.code || '', title: initial?.title || '', kind: initial?.kind || 'Bug',
    status: initial?.status || 'Open', priority: initial?.priority || 'Medium',
    assignee: initial?.assignee || 'You', description: initial?.description || '', labels: initial?.labels || '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const ce = validateMin(form.code, 'Code', 2) || (existingCodes.some((c) => c.toUpperCase() === form.code.trim().toUpperCase()) && form.code !== initial?.code ? 'This code is already used.' : undefined);
    if (ce) errs.code = ce;
    const te = validateMin(form.title, 'Title', 2);
    if (te) errs.title = te;
    setErrors(errs); setServerError('');
    if (Object.keys(errs).length) return;
    setBusy(true);
    try { await onSave({ ...form, code: form.code.trim(), title: form.title.trim() }); onClose(); }
    catch (err) { setServerError(toastText(err)); } finally { setBusy(false); }
  };

  return (
    <Modal title={initial ? 'Edit issue' : 'New issue'} onClose={onClose} wide>
      <form onSubmit={submit} noValidate>
        <FormNotice value={serverError} />
        <div className="form-grid">
          <Field label="Code" error={errors.code} hint="e.g. BUG-103">
            <input value={form.code} onChange={set('code')} placeholder="BUG-103" disabled={busy} />
          </Field>
          <Field label="Title" error={errors.title}>
            <input value={form.title} onChange={set('title')} placeholder="What is wrong or needed?" disabled={busy} />
          </Field>
          <Field label="Kind">
            <select value={form.kind} onChange={set('kind')} disabled={busy}>{ISSUE_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
          </Field>
          <Field label="Status">
            <select value={form.status} onChange={set('status')} disabled={busy}>{ISSUE_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
          </Field>
          <Field label="Priority">
            <select value={form.priority} onChange={set('priority')} disabled={busy}>{PRIORITIES.map((s) => <option key={s}>{s}</option>)}</select>
          </Field>
          <Field label="Assignee">
            <input value={form.assignee} onChange={set('assignee')} disabled={busy} />
          </Field>
          <Field label="Labels" hint="Comma separated">
            <input value={form.labels} onChange={set('labels')} placeholder="mobile, location" disabled={busy} />
          </Field>
          <Field label="Description">
            <textarea rows={3} value={form.description} onChange={set('description')} disabled={busy} />
          </Field>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
          <SubmitButton busy={busy} label={initial ? 'Save changes' : 'Create issue'} />
        </div>
      </form>
    </Modal>
  );
}
