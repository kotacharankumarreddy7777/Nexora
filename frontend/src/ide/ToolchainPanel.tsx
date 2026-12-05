import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FlaskConical, Loader2, Paintbrush, RefreshCw, Wrench, XCircle } from 'lucide-react';
import type { ToolchainTool, LanguageServerInfo, DebugAdapterInfo, PythonEnvInfo } from './agentClient';
import { toastText } from '../components/ui';
import type { Notify } from '../pages/types';

export type LangBridge = {
  toolchain: () => Promise<{ tools: ToolchainTool[]; servers: LanguageServerInfo[]; adapters: DebugAdapterInfo[] }>;
  pythonEnv: () => Promise<PythonEnvInfo>;
  createVenv: () => Promise<{ ok: boolean; stdout: string; stderr: string }>;
  langFormat: (file: string, language: string) => Promise<{ ok: boolean; stdout: string; stderr: string }>;
  langLint: (file?: string) => Promise<{ ok: boolean; stdout: string; stderr: string; tool: string }>;
  langTest: (language: string) => Promise<{ ok: boolean; stdout: string; stderr: string; runner: string }>;
};

function langOf(path: string): string {
  if (path.endsWith('.py')) return 'python';
  if (path.endsWith('.ts') || path.endsWith('.tsx')) return 'typescript';
  if (path.endsWith('.js') || path.endsWith('.jsx')) return 'javascript';
  if (path.endsWith('.cs')) return 'dotnet';
  if (path.endsWith('.go')) return 'go';
  if (path.endsWith('.rs')) return 'rust';
  if (path.endsWith('.java')) return 'java';
  if (path.endsWith('.dart')) return 'dart';
  return 'python';
}

export function ToolchainPanel({ bridge, notify, activePath }: {
  bridge: LangBridge;
  notify: Notify;
  activePath: string;
}) {
  const [tools, setTools] = useState<ToolchainTool[]>([]);
  const [servers, setServers] = useState<LanguageServerInfo[]>([]);
  const [adapters, setAdapters] = useState<DebugAdapterInfo[]>([]);
  const [pyEnv, setPyEnv] = useState<PythonEnvInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [output, setOutput] = useState('');
  const [filter, setFilter] = useState('All');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [tc, env] = await Promise.all([
        bridge.toolchain(),
        bridge.pythonEnv().catch(() => null),
      ]);
      setTools(tc.tools || []);
      setServers(tc.servers || []);
      setAdapters(tc.adapters || []);
      setPyEnv(env);
    } catch (e) { notify(toastText(e)); } finally { setLoading(false); }
  }, [bridge, notify]);

  useEffect(() => { void load(); }, [load]);

  const append = (s: string) => setOutput((o) => (o ? o + '\n' + s : s));

  const runFormat = async () => {
    if (!activePath) { notify('Open a file first.'); return; }
    setBusy('format');
    try {
      const r = await bridge.langFormat(activePath, langOf(activePath));
      append(`[format] ${activePath}: ${(r.stdout || r.stderr || '').trim() || (r.ok ? 'done' : 'failed')}`);
      notify(r.ok ? 'Formatted.' : 'Format failed — see Output.');
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const runLint = async () => {
    setBusy('lint');
    try {
      const r = await bridge.langLint(activePath || undefined);
      append(`[lint:${r.tool}] ${(r.stdout || r.stderr || '').trim().slice(0, 1200)}`);
      notify(r.ok ? 'Lint finished.' : 'Lint reported issues.');
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const runTest = async () => {
    const lang = langOf(activePath || 'test.py');
    setBusy('test');
    try {
      const r = await bridge.langTest(lang);
      append(`[test:${r.runner}] ${(r.stdout || r.stderr || '').trim().slice(0, 1500)}`);
      notify(r.ok ? 'Tests passed.' : 'Tests finished (check Output).');
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const runVenv = async () => {
    setBusy('venv');
    try {
      const r = await bridge.createVenv();
      append(`[venv] ${(r.stdout || r.stderr || '').trim() || (r.ok ? 'created .venv' : 'failed')}`);
      notify(r.ok ? 'Virtual environment created (.venv).' : 'Venv creation failed.');
      try { setPyEnv(await bridge.pythonEnv()); } catch { /* ignore */ }
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const foundCount = tools.filter((t) => t.found).length;
  const categories = ['All', ...Array.from(new Set(tools.map((t) => t.category)))];
  const shown = tools.filter((t) => filter === 'All' || t.category === filter);

  return (
    <div className="ide-side-body">
      <div className="ide-side-title">TOOLCHAIN MANAGER <Wrench size={14} /></div>
      <div className="tc-summary">
        <b>{foundCount}/{tools.length} tools detected</b>
        <button className="icon-btn" title="Re-detect" aria-label="Re-detect toolchains" onClick={() => void load()}><RefreshCw size={13} /></button>
      </div>
      {loading ? <p className="muted" style={{ fontSize: 10 }}>Detecting installed tools…</p> : (
        <>
          <div className="tc-filters">
            {categories.map((c) => (
              <button key={c} className={'chip ' + (filter === c ? 'active' : '')} onClick={() => setFilter(c)}>{c}</button>
            ))}
          </div>
          <div className="tc-list">
            {shown.map((t) => (
              <div key={t.id} className={'tc-row ' + (t.found ? 'found' : 'missing')}>
                <span className="tc-state">{t.found ? <CheckCircle2 size={14} /> : <XCircle size={14} />}</span>
                <div className="tc-info">
                  <b>{t.name}</b>
                  <small>{t.found ? t.version : `Missing — ${t.installHint}`}</small>
                </div>
              </div>
            ))}
            {shown.length === 0 && <p className="muted" style={{ fontSize: 10 }}>No tools in this category.</p>}
          </div>

          <h5>Python environment</h5>
          {pyEnv ? (
            <div className="sol-card" style={{ marginBottom: 10 }}>
              <div className="sol-row"><span>Interpreter</span><b>{pyEnv.version || '—'}</b></div>
              <div className="sol-row"><span>pip</span><b>{pyEnv.pipVersion || '—'}</b></div>
              <div className="sol-row"><span>Virtualenv</span><b>{pyEnv.venv || 'none in this folder'}</b></div>
            </div>
          ) : <p className="muted" style={{ fontSize: 10 }}>Open a folder to inspect Python.</p>}
          <div className="sol-actions">
            <button className="btn secondary small" onClick={() => void runVenv()} disabled={busy !== ''}>{busy === 'venv' ? 'Creating…' : 'Create .venv'}</button>
            <button className="btn secondary small" onClick={() => void runFormat()} disabled={busy !== '' || !activePath}><Paintbrush size={13} /> Format file</button>
            <button className="btn secondary small" onClick={() => void runLint()} disabled={busy !== ''}>{busy === 'lint' ? 'Linting…' : 'Lint'}</button>
            <button className="btn secondary small" onClick={() => void runTest()} disabled={busy !== ''}>{busy === 'test' ? 'Testing…' : 'Run tests'} <FlaskConical size={12} /></button>
          </div>

          <h5>Language servers</h5>
          {servers.map((s, i) => (
            <div key={i} className="tool-row">
              <span>{s.available ? '✓' : '·'} {s.language} — {s.server}</span>
              <small>{s.available ? 'active' : s.detail}</small>
            </div>
          ))}
          <h5>Debug adapters</h5>
          {adapters.map((a, i) => (
            <div key={i} className="tool-row">
              <span>{a.available ? '✓' : '·'} {a.language} — {a.adapter}</span>
              <small>{a.available ? 'available' : a.detail}</small>
            </div>
          ))}
          {output && <pre className="sol-output">{output.slice(-3500)}</pre>}
          {busy && <p className="muted" style={{ fontSize: 10 }}><Loader2 size={11} className="spin" /> Working…</p>}
        </>
      )}
    </div>
  );
}
