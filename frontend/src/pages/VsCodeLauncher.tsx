import React, { useCallback, useEffect, useState } from 'react';
import { Code2, ExternalLink, FolderOpen, Loader2, Monitor, RefreshCw } from 'lucide-react';
import { createAgentClient, getAgentToken, getAgentUrl, setAgentToken } from '../ide/agentClient';
import { toastText } from '../components/ui';
import type { Notify } from './types';

type LaunchResult = {
  ok: boolean;
  message: string;
  codePath?: string;
  path?: string;
  reusedWindow?: boolean;
};

/** Opens a real folder in the installed VS Code (original app) via the
 *  Windows Local Agent — no embedded editor, no simulation. */
export function VsCodeLauncher({ notify }: { notify: Notify }) {
  const [agentUrl, setAgentUrl] = useState(getAgentUrl());
  const [pairCode, setPairCode] = useState('');
  const [token, setToken] = useState(getAgentToken());
  const [connected, setConnected] = useState(false);
  const [folder, setFolder] = useState('');
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState<LaunchResult | null>(null);
  const [checking, setChecking] = useState(true);
  const [vscodeFound, setVscodeFound] = useState<boolean | null>(null);

  const client = createAgentClient(agentUrl, token);

  const applyToken = (t: string) => { setToken(t); setAgentToken(t); };

  const testConnection = useCallback(async () => {
    setBusy('connect');
    try {
      const c = createAgentClient(agentUrl, token);
      await c.health();
      setConnected(true);
      const st = await c.status().catch(() => null);
      setVscodeFound(!!st?.vscode?.installed);
      return true;
    } catch {
      setConnected(false);
      notify('Agent not reachable. Start it: cd local-agent then npm run dev');
      return false;
    } finally { setBusy(''); }
  }, [agentUrl, token, notify]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const c = createAgentClient(getAgentUrl(), getAgentToken());
        await c.health();
        if (!alive) return;
        setConnected(true);
        const st = await c.status().catch(() => null);
        if (alive) setVscodeFound(!!st?.vscode?.installed);
      } catch { if (alive) setConnected(false); }
      finally { if (alive) setChecking(false); }
    })();
    return () => { alive = false; };
  }, []);

  const pair = async () => {
    setBusy('pair');
    try {
      const r = await client.pair(pairCode, 'NEXORA VS Code Launcher');
      if (r?.token) { applyToken(r.token); setConnected(true); notify('Agent paired.'); }
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const openInVsCode = async () => {
    const target = folder.trim();
    if (!target) { notify('Type a full folder path on this PC first.'); return; }
    setBusy('open'); setResult(null);
    try {
      const r = await client.openInVsCode(target);
      setResult(r);
      notify(r.ok ? 'VS Code launching…' : 'Could not launch VS Code.');
    } catch (e) { setResult({ ok: false, message: toastText(e) }); } finally { setBusy(''); }
  };

  const openCurrentRoot = async () => {
    setBusy('openroot'); setResult(null);
    try {
      const r = await client.openRootInVsCode();
      setResult(r);
      notify(r.ok ? 'VS Code launching…' : 'Could not launch VS Code.');
    } catch (e) { setResult({ ok: false, message: toastText(e) }); } finally { setBusy(''); }
  };

  return (
    <>
      <div className="vscode-hero">
        <div className="vscode-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="#0E7F00" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
            <path d="M4 3.5 15 9.2v5.6L4 20.5a1.8 1.8 0 0 1-1.6-1.5V5a1.8 1.8 0 0 1 1.6-1.5Z" />
            <path d="M15 9.2 20.6 12a1.6 1.6 0 0 1 0 2.8L15 17.6" />
            <path d="M4 8.2 15 12 4 15.8" stroke="#43C62E" />
          </svg>
        </div>
        <h2>Open in Visual Studio Code</h2>
        <p>
          NEXORA manages your projects, tasks and teams. Your code opens in the
          <b> original VS Code app installed on this PC</b> — full IntelliSense, debugging,
          extensions and Git, exactly as Microsoft ships it. No embedded editor, nothing simulated.
        </p>
        <p className="muted">
          {checking ? 'Checking your PC…' : connected
            ? (vscodeFound === false
                ? 'VS Code was not detected on this PC yet. Install it from https://code.visualstudio.com then Refresh.'
                : 'VS Code detected. Choose a folder below — it takes two seconds.')
            : 'Connect the Windows Local Agent below to launch VS Code from here.'}
        </p>
      </div>

      <div className="connect-box vscode-connect">
        <b>Windows Local Development Agent</b>
        <div className="form-inline">
          <input value={agentUrl} onChange={(e) => setAgentUrl(e.target.value)} placeholder="Agent URL" aria-label="Agent URL" />
          <input value={pairCode} onChange={(e) => setPairCode(e.target.value)} placeholder="Pairing code (from local-agent/.env)" aria-label="Pairing code" />
          <button className="btn secondary" onClick={() => void testConnection()} disabled={busy === 'connect'}><Monitor size={14} /> Test connection</button>
          <button className="btn primary" onClick={() => void pair()} disabled={busy === 'pair' || !pairCode.trim()}>Pair device</button>
        </div>
        <div className="form-inline">
          <input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder={'Project folder, e.g. C:\\Users\\You\\Desktop\\my-project'} aria-label="Project folder path" />
          <button className="btn primary" onClick={() => void openInVsCode()} disabled={busy !== '' || !folder.trim() || !token}>
            {busy === 'open' ? <Loader2 size={14} className="spin" /> : <ExternalLink size={14} />} Open in VS Code
          </button>
          <button className="btn secondary" onClick={() => void openCurrentRoot()} disabled={busy !== '' || !token}>
            <FolderOpen size={14} /> Open agent folder
          </button>
          <button className="btn secondary" onClick={() => void testConnection()} disabled={busy !== ''}><RefreshCw size={13} /> Refresh</button>
        </div>
        <small>{connected ? 'Agent connected.' : 'Start the agent (local-agent then npm run dev), then pair once.'}{token ? ' Device token saved on this PC.' : ''}</small>
      </div>

      {result && (
        <div className={result.ok ? 'vscode-result ok' : 'vscode-result err'} role="status">
          <b>{result.ok ? 'VS Code is launching' : 'Could not open VS Code'}</b>
          <p>{result.message}</p>
          {result.path && <p className="muted">Folder: {result.path}</p>}
          {result.codePath && <p className="muted">Executable: {result.codePath}</p>}
          {!result.ok && <p className="muted">Install VS Code from https://code.visualstudio.com, restart the agent, then try again.</p>}
        </div>
      )}

      <div className="vscode-tips">
        <div><Code2 size={16} /><b>Full original editor</b><span>Every extension, debugger and language server you already have installed.</span></div>
        <div><FolderOpen size={16} /><b>Real files on disk</b><span>Nothing is copied or synced — VS Code edits your actual project folder.</span></div>
        <div><ExternalLink size={16} /><b>One click from NEXORA</b><span>Projects, tasks, Git and docs stay here; coding happens where it belongs.</span></div>
      </div>
    </>
  );
}
