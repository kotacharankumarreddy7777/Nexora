import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot, Bug, Check, ClipboardList, Database, FileText, Loader2, Play, RefreshCw, Rocket,
  RotateCcw, Send, ShieldAlert, Sparkles, SquareTerminal, Trash2, Wrench, X,
} from 'lucide-react';
import type { AgentClient, AgentPlan } from './agentClient';
import { toastText } from '../components/ui';
import type { Notify } from '../pages/types';
import { api as backendApi } from '../api/client';

type Msg = { role: 'user' | 'assistant'; content: string };
type ProviderId = 'gemini' | 'openai' | 'anthropic' | 'openai-compatible';

const PROVIDERS: { id: ProviderId; label: string; models: string[] }[] = [
  { id: 'gemini', label: 'Google Gemini', models: ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-1.5-flash'] },
  { id: 'openai', label: 'OpenAI', models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'] },
  { id: 'anthropic', label: 'Anthropic Claude', models: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'] },
  { id: 'openai-compatible', label: 'OpenAI-compatible (Groq etc.)', models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'] },
];

const ACTIONS = [
  { id: 'explain', label: 'Explain selection', icon: FileText, prompt: (sel: string, file: string) => `Explain this code from ${file || 'the current file'} concisely, then list key risks:\n\n${sel}` },
  { id: 'fix', label: 'Fix errors', icon: Bug, prompt: (sel: string, file: string) => `Find and fix bugs in this code from ${file || 'the current file'}. Return the corrected code with a short explanation:\n\n${sel}` },
  { id: 'tests', label: 'Generate tests', icon: Check, prompt: (sel: string, file: string) => `Write thorough unit tests for this code from ${file || 'the current file'}. Use the project test framework if obvious:\n\n${sel}` },
  { id: 'docs', label: 'Generate docs', icon: FileText, prompt: (sel: string, file: string) => `Write clear documentation (purpose, usage, params, examples) for this code from ${file || 'the current file'}:\n\n${sel}` },
  { id: 'refactor', label: 'Refactor', icon: Wrench, prompt: (sel: string) => `Refactor this code for readability and safety without changing behaviour. Return the refactored code plus a bullet list of changes:\n\n${sel}` },
  { id: 'review', label: 'Review code', icon: ShieldAlert, prompt: (sel: string, file: string) => `Do a senior code review of ${file || 'this code'}: correctness, security, performance, style. Be specific with line references:\n\n${sel}` },
  { id: 'security', label: 'Security analysis', icon: ShieldAlert, prompt: (sel: string) => `Perform a security analysis of this code. List vulnerabilities by severity with fixes:\n\n${sel}` },
  { id: 'sql', label: 'Generate SQL/API', icon: Database, prompt: (sel: string) => `Based on this context, generate the SQL (DDL + key queries) and a minimal REST API sketch:\n\n${sel}` },
  { id: 'terminal', label: 'Explain terminal output', icon: SquareTerminal, prompt: (sel: string) => `Explain this terminal output and suggest the next command(s):\n\n${sel}` },
  { id: 'arch', label: 'Architecture advice', icon: Rocket, prompt: (sel: string) => `Give architecture recommendations for this project/context, including trade-offs:\n\n${sel}` },
];

export function AiPanel({ client, notify, activePath, getSelection, getTerminalText }: {
  client: AgentClient;
  notify: Notify;
  activePath: string;
  getSelection: () => string;
  getTerminalText: () => string;
}) {
  const [provider, setProvider] = useState<ProviderId>('gemini');
  const [model, setModel] = useState(PROVIDERS[0].models[0]);
  const [apiKey, setApiKey] = useState('');
  const [status, setStatus] = useState<{ configured: boolean; provider: string; model: string } | null>(null);
  const [pingResult, setPingResult] = useState('');
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState('');
  const [plan, setPlan] = useState<AgentPlan | null>(null);
  const [snapshot, setSnapshot] = useState<{ path: string; existed: boolean; content?: string }[] | null>(null);
  const [applyOutput, setApplyOutput] = useState('');
  const [goal, setGoal] = useState('');
  const [reqText, setReqText] = useState('');
  const [createdTasks, setCreatedTasks] = useState<string[]>([]);

  const loadStatus = useCallback(async () => {
    try { setStatus(await client.aiStatus()); } catch { setStatus(null); }
  }, [client]);

  useEffect(() => { void loadStatus(); }, [loadStatus]);

  useEffect(() => {
    const p = PROVIDERS.find((x) => x.id === provider);
    if (p && !p.models.includes(model)) setModel(p.models[0]);
  }, [provider, model]);

  const opts = () => ({
    provider,
    model,
    ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
  });

  const doPing = async () => {
    setBusy('ping'); setPingResult('');
    try {
      const r = await client.aiPing(opts());
      setPingResult(r.ok ? `Connected — ${r.provider}/${r.model}: ${r.detail}` : `Not working — ${r.detail}`);
      notify(r.ok ? 'AI provider connected.' : 'AI provider check failed.');
    } catch (e) { setPingResult(toastText(e)); } finally { setBusy(''); }
  };

  const sendChat = async (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const next: Msg[] = [...messages, { role: 'user', content: clean }];
    setMessages(next);
    setInput('');
    setBusy('chat');
    try {
      const r = await client.aiChat(next.map((m) => ({ role: m.role, content: m.content })), {
        ...opts(),
        contextFiles: activePath ? [activePath] : [],
      });
      setMessages([...next, { role: 'assistant', content: r.content }]);
    } catch (e) {
      setMessages([...next, { role: 'assistant', content: `AI error: ${toastText(e)}` }]);
    } finally { setBusy(''); }
  };

  const runAction = async (prompt: string) => {
    setBusy('action');
    try {
      const r = await client.aiChat([{ role: 'system', content: 'You are a senior engineer inside the NEXORA IDE. Be precise and practical.' }, { role: 'user', content: prompt }], {
        ...opts(),
        contextFiles: activePath ? [activePath] : [],
      });
      setMessages((m) => [...m, { role: 'assistant', content: r.content }]);
    } catch (e) {
      setMessages((m) => [...m, { role: 'assistant', content: `AI error: ${toastText(e)}` }]);
    } finally { setBusy(''); }
  };

  const convertToTasks = async () => {
    if (!reqText.trim()) { notify('Paste requirements first.'); return; }
    setBusy('tasks');
    try {
      const r = await client.aiChat([
        { role: 'system', content: 'Convert requirements into a JSON array ONLY: [{"title":"...","priority":"Low|Medium|High","due":"..."}]. Max 8 items. No prose.' },
        { role: 'user', content: reqText },
      ], opts());
      const match = r.content.match(/\[[\s\S]*\]/);
      if (!match) throw new Error('AI did not return a task list');
      const items = JSON.parse(match[0]) as { title: string; priority?: string; due?: string }[];
      const created: string[] = [];
      for (const [i, item] of items.slice(0, 8).entries()) {
        const code = `AI-${Date.now().toString().slice(-4)}-${i + 1}`;
        const task = await backendApi.createTask({
          code, title: item.title, description: `From requirements: ${reqText.slice(0, 200)}`,
          status: 'Todo', priority: item.priority || 'Medium', assignee: 'You', due: item.due || 'Unscheduled', project_id: null, parent_id: null,
        });
        created.push(`${task.code} — ${task.title}`);
      }
      setCreatedTasks(created);
      notify(`Created ${created.length} task(s) in the workspace backend.`);
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const proposePlan = async () => {
    if (!goal.trim()) { notify('Describe the goal first.'); return; }
    setBusy('plan'); setPlan(null); setSnapshot(null); setApplyOutput('');
    try {
      const r = await client.aiPlan(goal, activePath ? [activePath] : [], opts());
      setPlan(r.plan);
      setApplyOutput(`Summary: ${r.plan.summary}\nSteps:\n${r.plan.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
      notify(`${r.plan.changes.length} file change(s) proposed — review before approving.`);
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const approveApply = async () => {
    if (!plan?.changes.length) return;
    setBusy('apply');
    try {
      const snap = await client.aiSnapshot(plan.changes.map((c) => c.path));
      setSnapshot(snap.snapshot);
      const r = await client.aiApply(plan.changes);
      setApplyOutput((o) => o + `\n\nApplied: ${r.applied.join(', ') || 'none'}${r.errors.length ? `\nErrors: ${r.errors.join('; ')}` : ''}\nRollback snapshot saved — use Rollback to undo.`);
      notify(r.ok ? 'Changes applied.' : 'Apply finished with errors.');
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const runApprovedTest = async () => {
    const cmd = plan?.testCommand;
    if (!cmd) return;
    setBusy('test');
    try {
      const r = await client.aiRunApproved(cmd);
      setApplyOutput((o) => o + `\n\n$ ${cmd}\n${(r.stdout || r.stderr || '').trim().slice(0, 2500)}${r.ok ? '' : '\n[command failed — review output]'}`);
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const rollback = async () => {
    if (!snapshot) return;
    setBusy('rollback');
    try {
      const r = await client.aiRollback(snapshot);
      setApplyOutput((o) => o + `\n\nRolled back: ${r.restored.join(', ')}`);
      setSnapshot(null);
      notify('Rollback complete.');
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  return (
    <div className="ide-side-body">
      <div className="ide-side-title">AI ASSISTANT <Bot size={14} /></div>
      <div className="ai-config">
        <label>Provider
          <select value={provider} onChange={(e) => setProvider(e.target.value as ProviderId)}>
            {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label>Model
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            {(PROVIDERS.find((p) => p.id === provider)?.models || []).map((m) => <option key={m}>{m}</option>)}
          </select>
        </label>
        <label>API key (optional override — stays on this PC via agent)
          <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Leave empty to use agent .env" autoComplete="off" />
        </label>
        <div className="sol-actions">
          <button className="btn secondary small" onClick={() => void doPing()} disabled={busy !== ''}>{busy === 'ping' ? 'Testing…' : 'Test connection'}</button>
          <button className="btn secondary small" onClick={() => void loadStatus()}><RefreshCw size={12} /> Status</button>
        </div>
        <p className="muted" style={{ fontSize: 9 }}>
          Agent configured: {status ? (status.configured ? `${status.provider}/${status.model}` : 'no key in agent .env') : 'unknown'}
        </p>
        {pingResult && <p className={'ai-ping ' + (pingResult.startsWith('Connected') ? 'ok' : 'err')}>{pingResult}</p>}
        <p className="muted" style={{ fontSize: 9 }}>Keys live in <code>local-agent/.env</code> on this PC. The browser never stores provider keys (this field is sent once to the agent per request).</p>
      </div>

      <h5><Sparkles size={12} /> Quick actions</h5>
      <div className="ai-actions">
        {ACTIONS.map((a) => {
          const Icon = a.icon;
          return (
            <button key={a.id} className="btn secondary small" disabled={busy !== ''} onClick={() => {
              const sel = a.id === 'terminal' ? getTerminalText() : getSelection();
              if (!sel.trim()) { notify(a.id === 'terminal' ? 'Terminal has no output yet.' : 'Select code in the editor first.'); return; }
              void runAction(a.prompt(sel, activePath));
            }}>
              <Icon size={12} /> {a.label}
            </button>
          );
        })}
      </div>

      <h5>Requirements → Tasks</h5>
      <textarea value={reqText} onChange={(e) => setReqText(e.target.value)} rows={3} placeholder="Paste requirements… e.g. Users must reset passwords via email links with expiry." aria-label="Requirements text" style={{ width: '100%', boxSizing: 'border-box' }} />
      <button className="btn secondary small" style={{ marginTop: 6 }} onClick={() => void convertToTasks()} disabled={busy !== '' || !reqText.trim()}><ClipboardList size={13} /> Convert to tasks</button>
      {createdTasks.length > 0 && (
        <div className="ai-tasks-created">{createdTasks.map((t) => <div key={t}>✓ {t}</div>)}</div>
      )}

      <h5>Agent mode (plan → approve → apply)</h5>
      <textarea value={goal} onChange={(e) => setGoal(e.target.value)} rows={3} placeholder="Goal, e.g. Add input validation to the signup handler and a test for it" aria-label="Agent goal" style={{ width: '100%', boxSizing: 'border-box' }} />
      <div className="sol-actions">
        <button className="btn primary small" onClick={() => void proposePlan()} disabled={busy !== '' || !goal.trim()}><Rocket size={13} /> Propose plan</button>
        <button className="btn secondary small" onClick={() => void approveApply()} disabled={busy !== '' || !plan?.changes.length}><Check size={13} /> Approve + apply</button>
        {plan?.testCommand && <button className="btn secondary small" onClick={() => void runApprovedTest()} disabled={busy !== ''}><Play size={12} /> Run: {plan.testCommand}</button>}
        <button className="btn danger small" onClick={() => void rollback()} disabled={busy !== '' || !snapshot}><RotateCcw size={13} /> Rollback</button>
      </div>
      {plan && (
        <div className="ai-plan">
          <b>{plan.summary}</b>
          {plan.changes.map((c) => (
            <div key={c.path} className="ai-change">
              <span>{c.action === 'create' ? '＋' : '✎'} {c.path}</span><small>{c.summary}</small>
            </div>
          ))}
        </div>
      )}
      {applyOutput && <pre className="sol-output">{applyOutput.slice(-3500)}</pre>}

      <h5>Chat</h5>
      <div className="ai-chat">
        {messages.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>Ask about the code, project structure, or paste an error. The active file is included as context.</p> : messages.map((m, i) => (
          <div key={i} className={'ai-msg ' + m.role}>
            <b>{m.role === 'user' ? 'You' : 'AI'}</b>
            <pre>{m.content}</pre>
          </div>
        ))}
        {busy === 'chat' && <p className="muted" style={{ fontSize: 10 }}><Loader2 size={11} className="spin" /> Thinking…</p>}
      </div>
      <form className="form-inline" style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); void sendChat(input); }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask AI…" aria-label="AI chat input" />
        <button type="submit" className="btn primary" disabled={!input.trim() || busy !== ''}><Send size={14} /></button>
        <button type="button" className="btn secondary" onClick={() => setMessages([])} title="Clear conversation"><Trash2 size={14} /></button>
      </form>
      <p className="muted" style={{ fontSize: 9 }}>History lives in this panel session. Agent mode never edits files without your Approve click, and every apply is audited + rollback-able.</p>
    </div>
  );
}
