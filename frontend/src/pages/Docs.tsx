import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, MessageSquare, Plus, Send, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { DocItem, DiscussionItem } from '../types';
import { PageHead, Card, Spinner, ErrorBox, EmptyState, Field, Modal, SubmitButton, FormNotice, validateMin, toastText } from '../components/ui';
import type { Notify } from './types';

export function Docs({ notify, bump }: { notify: Notify; bump: () => void }) {
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ title: '', category: 'Guide', content: '' });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const list = await api.listDocs();
      setDocs(list);
      setSelectedId((cur) => (cur && list.some((d) => d.id === cur) ? cur : list[0]?.id ?? null));
    } catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const selected = docs.find((d) => d.id === selectedId) || null;

  const startCreate = () => { setDraft({ title: '', category: 'Guide', content: '' }); setFormError(''); setEditing(false); setShowCreate(true); };
  const startEdit = () => {
    if (!selected) return;
    setDraft({ title: selected.title, category: selected.category, content: selected.content });
    setFormError(''); setEditing(true); setShowCreate(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setFormError('');
    const te = validateMin(draft.title, 'Title', 2);
    if (te) { setFormError(te); return; }
    setBusy(true);
    try {
      if (editing && selected) {
        const updated = await api.updateDoc(selected.id, draft);
        setDocs((ds) => ds.map((d) => (d.id === updated.id ? updated : d)));
        notify('Document saved.');
      } else {
        const created = await api.createDoc(draft);
        setDocs((ds) => [created, ...ds]); setSelectedId(created.id);
        notify('Document created.');
      }
      setShowCreate(false); bump();
    } catch (err) { setFormError(toastText(err)); } finally { setBusy(false); }
  };

  const remove = async (d: DocItem) => {
    if (!window.confirm(`Delete document "${d.title}"?`)) return;
    try {
      await api.deleteDoc(d.id);
      const rest = docs.filter((x) => x.id !== d.id);
      setDocs(rest); setSelectedId(rest[0]?.id ?? null);
      notify('Document deleted.'); bump();
    } catch (e) { notify(toastText(e)); }
  };

  return (
    <>
      <PageHead eyebrow="WORKSPACE" title="Documentation" desc="Project specifications, architecture notes and technical documentation."
        action={<button className="btn primary" onClick={startCreate}><Plus size={16} /> New document</button>} />
      {loading ? <Spinner label="Loading documents…" /> : error ? <ErrorBox message={error} onRetry={() => void load()} /> : docs.length === 0 ? (
        <Card><EmptyState icon={<BookOpen size={20} />} title="No documents yet" desc="Create your first specification or guide."
          action={<button className="btn primary small" onClick={startCreate}><Plus size={14} /> New document</button>} /></Card>
      ) : (
        <div className="docs-layout">
          <Card className="docs-list">
            <h3>Documents</h3>
            {docs.map((d) => (
              <button key={d.id} className={'doc-item ' + (d.id === selectedId ? 'active' : '')} onClick={() => setSelectedId(d.id)}>
                <b>{d.title}</b><small>{d.category} · {d.updated || '—'}</small>
              </button>
            ))}
          </Card>
          <Card className="docs-view">
            {selected ? (
              <>
                <div className="doc-view-head">
                  <div><h3>{selected.title}</h3><p className="muted">{selected.category} · Updated {selected.updated || '—'}</p></div>
                  <div className="row-actions">
                    <button className="btn secondary small" onClick={startEdit}>Edit</button>
                    <button className="btn danger small" onClick={() => void remove(selected)}><Trash2 size={13} /> Delete</button>
                  </div>
                </div>
                <div className="doc-content">{selected.content || 'No content yet. Click Edit to add content.'}</div>
              </>
            ) : <EmptyState icon={<BookOpen size={20} />} title="Select a document" desc="Choose a document from the list." />}
          </Card>
        </div>
      )}
      {showCreate && (
        <Modal title={editing ? 'Edit document' : 'New document'} onClose={() => setShowCreate(false)} wide>
          <form onSubmit={save} noValidate>
            <FormNotice value={formError} />
            <div className="form-grid">
              <Field label="Title" error={formError && draft.title.trim().length < 2 ? formError : undefined}>
                <input value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} placeholder="Document title" disabled={busy} />
              </Field>
              <Field label="Category">
                <input value={draft.category} onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value }))} disabled={busy} />
              </Field>
              <Field label="Content (Markdown supported)">
                <textarea rows={10} value={draft.content} onChange={(e) => setDraft((d) => ({ ...d, content: e.target.value }))} disabled={busy} />
              </Field>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn secondary" onClick={() => setShowCreate(false)}>Cancel</button>
              <SubmitButton busy={busy} label={editing ? 'Save document' : 'Create document'} />
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export function Discussions({ notify, bump }: { notify: Notify; bump: () => void }) {
  const [items, setItems] = useState<DiscussionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ title: '', body: '', pinned: false });
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setItems(await api.listDiscussions()); }
    catch (e) { setError(toastText(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setFormError('');
    const te = validateMin(form.title, 'Title', 2);
    if (te) { setFormError(te); return; }
    setBusy(true);
    try {
      const created = await api.createDiscussion({ title: form.title.trim(), body: form.body, author: 'You', pinned: form.pinned });
      setItems((xs) => [created, ...xs].sort((a, b) => b.pinned - a.pinned));
      setShowCreate(false); setForm({ title: '', body: '', pinned: false });
      notify('Discussion started.'); bump();
    } catch (err) { setFormError(toastText(err)); } finally { setBusy(false); }
  };

  const reply = async (d: DiscussionItem) => {
    try {
      const updated = await api.replyDiscussion(d.id);
      setItems((xs) => xs.map((x) => (x.id === d.id ? updated : x)));
      notify('Reply added.');
    } catch (e) { notify(toastText(e)); }
  };

  const remove = async (d: DiscussionItem) => {
    if (!window.confirm(`Delete discussion "${d.title}"?`)) return;
    try { await api.deleteDiscussion(d.id); setItems((xs) => xs.filter((x) => x.id !== d.id)); notify('Discussion deleted.'); bump(); }
    catch (e) { notify(toastText(e)); }
  };

  return (
    <>
      <PageHead eyebrow="WORKSPACE" title="Discussions" desc="Project conversations and engineering decisions."
        action={<button className="btn primary" onClick={() => setShowCreate(true)}><Plus size={16} /> New discussion</button>} />
      {loading ? <Spinner label="Loading discussions…" /> : error ? <ErrorBox message={error} onRetry={() => void load()} /> : items.length === 0 ? (
        <Card><EmptyState icon={<MessageSquare size={20} />} title="No discussions yet" desc="Start the first conversation for your team."
          action={<button className="btn primary small" onClick={() => setShowCreate(true)}><Plus size={14} /> New discussion</button>} /></Card>
      ) : (
        <div className="discussion-list">
          {items.map((d) => (
            <Card key={d.id} className="discussion-card">
              <div className="discussion-top">
                <h3>{d.title} {d.pinned ? <span className="pin-tag">Pinned</span> : null}</h3>
                <button className="icon-btn" onClick={() => void remove(d)} aria-label="Delete discussion"><Trash2 size={15} /></button>
              </div>
              {d.body && <p className="discussion-body">{d.body}</p>}
              <div className="discussion-meta">
                <span>Started by {d.author}</span><span>{d.replies} replies</span>
                <button className="btn secondary small" onClick={() => void reply(d)}><Send size={13} /> Reply</button>
              </div>
            </Card>
          ))}
        </div>
      )}
      {showCreate && (
        <Modal title="New discussion" onClose={() => setShowCreate(false)} wide>
          <form onSubmit={create} noValidate>
            <FormNotice value={formError} />
            <div className="form-grid">
              <Field label="Title" error={formError && form.title.trim().length < 2 ? formError : undefined}>
                <input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="Discussion topic" disabled={busy} />
              </Field>
              <Field label="Message">
                <textarea rows={4} value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} disabled={busy} />
              </Field>
              <label className="check-row">
                <input type="checkbox" checked={form.pinned} onChange={(e) => setForm((f) => ({ ...f, pinned: e.target.checked }))} disabled={busy} />
                Pin this discussion
              </label>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn secondary" onClick={() => setShowCreate(false)}>Cancel</button>
              <SubmitButton busy={busy} label="Start discussion" />
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
