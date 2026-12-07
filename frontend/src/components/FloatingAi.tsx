import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Loader2, Send, Sparkles, X } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { toastText } from '../components/ui';
import type { Notify } from '../pages/types';

type Msg = { role: 'user' | 'assistant'; content: string };
type AiStatus = import('../api/client').AiStatus;

const CONV_KEY = 'nexora-ai-conversation';
const OPEN_KEY = 'nexora-ai-open';

function pageLabel(pathname: string): string {
  if (pathname.startsWith('/code')) return 'VS Code launcher';
  if (pathname.startsWith('/projects')) return 'Projects';
  if (pathname.startsWith('/tasks')) return 'My Tasks';
  if (pathname.startsWith('/teams')) return 'Teams';
  if (pathname.startsWith('/repository')) return 'Repository';
  if (pathname.startsWith('/pull-requests')) return 'Pull Requests';
  if (pathname.startsWith('/issues')) return 'Issues';
  if (pathname.startsWith('/docs')) return 'Docs';
  if (pathname.startsWith('/discussions')) return 'Discussions';
  if (pathname.startsWith('/activity')) return 'Activity';
  if (pathname.startsWith('/analytics')) return 'Analytics';
  if (pathname.startsWith('/settings')) return 'Settings';
  if (pathname === '/') return 'Dashboard';
  return pathname;
}

/** Global floating AI assistant — fixed-position, above every screen,
 *  visible on login-adjacent shell too (mounted once in App). */
export function FloatingAi({ notify, pathname }: { notify: Notify; pathname: string }) {
  const [open, setOpen] = useState<boolean>(() => { try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; } });
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [convId, setConvId] = useState<string>(() => { try { return localStorage.getItem(CONV_KEY) || ''; } catch { return ''; } });
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const persist = (nextOpen: boolean, nextConv: string) => {
    try {
      localStorage.setItem(OPEN_KEY, nextOpen ? '1' : '0');
      if (nextConv) localStorage.setItem(CONV_KEY, nextConv);
    } catch { /* ignore */ }
  };

  const toggle = (next?: boolean) => {
    const v = next ?? !open;
    setOpen(v);
    persist(v, convId);
    if (v) window.setTimeout(() => inputRef.current?.focus(), 60);
  };

  const loadStatus = useCallback(async () => {
    try { setStatus(await api.aiStatus()); } catch { setStatus(null); }
  }, []);

  useEffect(() => { void loadStatus(); }, [loadStatus, pathname]);

  useEffect(() => {
    if (!open || !convId || messages.length) return;
    let alive = true;
    (async () => {
      try {
        const h = await api.aiHistory(convId);
        if (alive && h.messages?.length) {
          setMessages(h.messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })));
        }
      } catch { /* new conversation */ }
    })();
    return () => { alive = false; };
  }, [open, convId, messages.length]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy, open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    const next: Msg[] = [...messages, { role: 'user', content: text }];
    setMessages(next);
    setInput('');
    setBusy(true);
    try {
      const r = await api.aiChat({ message: text, conversation_id: convId || undefined, page: pageLabel(pathname) });
      if (r.conversation_id && r.conversation_id !== convId) {
        setConvId(r.conversation_id);
        persist(true, r.conversation_id);
      }
      setMessages([...next, { role: 'assistant', content: r.content }]);
    } catch (err) {
      const msg = err instanceof ApiError && (err.status === 401 || err.status === 502)
        ? toastText(err)
        : toastText(err);
      setMessages([...next, { role: 'assistant', content: `AI error: ${msg}` }]);
    } finally { setBusy(false); }
  };

  const suggestions = [
    'Summarize what I should do next in NEXORA',
    'Explain this page and what I can do here',
    'Help me plan my next task',
  ];

  return (
    <>
      {open && (
        <section className="ai-float-panel" aria-label="NEXORA AI assistant" role="dialog">
          <div className="ai-float-head">
            <span className="ai-float-badge"><Bot size={16} /></span>
            <div className="ai-float-titles">
              <b>NEXORA AI</b>
              <small>{status ? (status.configured ? `${status.provider} · ${status.model}` : 'Not configured — add GROQ_API_KEY in backend/.env') : 'Checking…'}</small>
            </div>
            <button type="button" className="icon-btn" onClick={() => toggle(false)} aria-label="Close AI assistant"><X size={16} /></button>
          </div>

          <div className="ai-float-msgs" ref={scrollRef}>
            {messages.length === 0 ? (
              <div className="ai-float-empty">
                <Sparkles size={20} />
                <p>Ask anything about your projects, tasks, code or this page. I can see which screen you’re on: <b>{pageLabel(pathname)}</b>.</p>
                <div className="ai-float-suggest">
                  {suggestions.map((s) => (
                    <button key={s} type="button" className="chip" onClick={() => { setInput(s); inputRef.current?.focus(); }}>{s}</button>
                  ))}
                </div>
              </div>
            ) : messages.map((m, i) => (
              <div key={i} className={'ai-msg ' + m.role}>
                <b>{m.role === 'user' ? 'You' : 'NEXORA AI'}</b>
                <pre>{m.content}</pre>
              </div>
            ))}
            {busy && <p className="muted" style={{ fontSize: 11 }}><Loader2 size={12} className="spin" /> Thinking…</p>}
          </div>

          <form className="ai-float-form" onSubmit={(ev) => void send(ev)}>
            <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask NEXORA AI…" aria-label="Ask NEXORA AI" />
            <button type="submit" className="btn primary" disabled={busy || !input.trim()} aria-label="Send message"><Send size={15} /></button>
          </form>
          <p className="muted ai-float-note">Groq via backend (`GROQ_API_KEY`). History is saved per user in Neon.</p>
        </section>
      )}

      <button
        type="button"
        className={'ai-float-btn' + (open ? ' open' : '')}
        onClick={() => toggle()}
        aria-label={open ? 'Close NEXORA AI' : 'Open NEXORA AI assistant'}
        aria-expanded={open}
        title="NEXORA AI — ask anything (Esc to close)"
      >
        {open ? <X size={22} /> : <Bot size={22} />}
        <span className="ai-float-label">AI</span>
      </button>
    </>
  );
}
