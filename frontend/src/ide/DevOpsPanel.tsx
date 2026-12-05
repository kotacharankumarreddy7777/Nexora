import React, { useCallback, useEffect, useState } from 'react';
import {
  Bug, CheckCircle2, FlaskConical, Globe, History, Loader2, Play, Rocket, RotateCcw,
  ShieldAlert, SquareTerminal,
} from 'lucide-react';
import type { AgentClient, TestRunRecord, DeployRecord } from './agentClient';
import { toastText } from '../components/ui';
import type { Notify } from '../pages/types';

const LANGS = ['python', 'javascript', 'typescript', 'dotnet', 'go', 'rust', 'java'] as const;

export function DevOpsPanel({ client, notify }: { client: AgentClient; notify: Notify }) {
  const [tab, setTab] = useState<'testing' | 'deploy'>('testing');
  return (
    <div className="ide-side-body">
      <div className="ide-side-title">TESTING & DEVOPS</div>
      <div className="panel-tabs inline centre-tabs">
        <button className={tab === 'testing' ? 'selected' : ''} onClick={() => setTab('testing')}><FlaskConical size={13} /> Testing</button>
        <button className={tab === 'deploy' ? 'selected' : ''} onClick={() => setTab('deploy')}><Rocket size={13} /> Deployment</button>
      </div>
      {tab === 'testing' ? <TestingTab client={client} notify={notify} /> : <DeployTab client={client} notify={notify} />}
    </div>
  );
}

function TestingTab({ client, notify }: { client: AgentClient; notify: Notify }) {
  const [language, setLanguage] = useState<string>('python');
  const [detected, setDetected] = useState<Record<string, string[]>>({});
  const [history, setHistory] = useState<TestRunRecord[]>([]);
  const [busy, setBusy] = useState('');
  const [output, setOutput] = useState('');
  const [coverage, setCoverage] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [d, h] = await Promise.all([client.testDetect().catch(() => ({})), client.testHistory().catch(() => [])]);
      setDetected(d as Record<string, string[]>);
      setHistory(Array.isArray(h) ? h : []);
    } catch { /* keep */ }
  }, [client]);

  useEffect(() => { void refresh(); }, [refresh]);

  const run = async (kind: string) => {
    setBusy(kind);
    try {
      const r = await client.testRun(kind, language);
      setOutput(`[${kind}:${language}] ${r.ok ? 'OK' : 'FAILED'} — ${r.summary}\n\n${r.output.slice(-3000)}`);
      notify(r.ok ? `${kind} passed.` : `${kind} finished with issues.`);
      await refresh();
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const runCoverage = async () => {
    setBusy('coverage'); setCoverage('');
    try {
      const r = await client.testCoverage(language);
      setCoverage(`[${r.tool}] ${r.text.slice(0, 3000)}`);
    } catch (e) { setCoverage(toastText(e)); } finally { setBusy(''); }
  };

  const kinds: { id: string; label: string }[] = [
    { id: 'unit', label: 'Unit tests' },
    { id: 'integration', label: 'Integration tests' },
    { id: 'e2e', label: 'E2E tests' },
    { id: 'lint', label: 'Lint' },
    { id: 'typecheck', label: 'Type check' },
    { id: 'build', label: 'Build verify' },
    { id: 'audit', label: 'Dependency audit' },
  ];

  return (
    <div>
      <label style={{ fontSize: 10, fontWeight: 600, color: '#344b37' }}>Language
        <select value={language} onChange={(e) => setLanguage(e.target.value)} style={{ width: '100%', marginTop: 5, border: '1px solid #d4e2d1', borderRadius: 7, padding: 8, fontSize: 11 }} aria-label="Test language">
          {LANGS.map((l) => <option key={l}>{l}</option>)}
        </select>
      </label>

      <h5>Detected in this folder</h5>
      {Object.entries(detected).map(([k, v]) => (
        <div key={k} className="tool-row"><span>{k}</span><small>{v.length ? v.join(', ') : '—'}</small></div>
      ))}
      {Object.keys(detected).length === 0 && <p className="muted" style={{ fontSize: 10 }}>Open a project folder first.</p>}

      <div className="test-actions">
        {kinds.map((k) => (
          <button key={k.id} className="btn secondary small" onClick={() => void run(k.id)} disabled={busy !== ''}>
            {busy === k.id ? <Loader2 size={12} className="spin" /> : <Play size={12} />} {k.label}
          </button>
        ))}
        <button className="btn secondary small" onClick={() => void runCoverage()} disabled={busy !== ''}>
          {busy === 'coverage' ? <Loader2 size={12} className="spin" /> : <Bug size={12} />} Coverage
        </button>
      </div>
      {output && <pre className="sol-output">{output}</pre>}
      {coverage && <pre className="sol-output">{coverage}</pre>}

      <h5><History size={12} /> Test history</h5>
      {history.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No runs yet in this agent session.</p> : history.slice(0, 12).map((h) => (
        <button key={h.id} className="history-item" onClick={() => setOutput(`[${h.kind}:${h.language}] ${h.summary}\n\n${h.output.slice(-3000)}`)}>
          <span>{h.ok ? '✓' : '✗'} {h.kind} ({h.language}) — {h.summary}</span>
          <small>{new Date(h.at).toLocaleTimeString()} · {(h.durationMs / 1000).toFixed(1)}s</small>
        </button>
      ))}
      <p className="muted" style={{ fontSize: 9 }}>Coverage runs the real tool when installed (coverage.py / node coverage / coverlet); missing tools are reported with install hints.</p>
    </div>
  );
}

function DeployTab({ client, notify }: { client: AgentClient; notify: Notify }) {
  const [env, setEnv] = useState<'development' | 'staging' | 'production'>('development');
  const [targetUrl, setTargetUrl] = useState('');
  const [vercel, setVercel] = useState<{ configured: boolean; detail: string; deployments: { id: string; url: string; state: string }[] } | null>(null);
  const [render, setRender] = useState<{ configured: boolean; detail: string; services: { id: string; name: string }[] } | null>(null);
  const [gh, setGh] = useState<{ configured: boolean; detail: string; runs: { id: number; name: string; status: string; conclusion: string | null }[] } | null>(null);
  const [ghOwner, setGhOwner] = useState('');
  const [ghRepo, setGhRepo] = useState('');
  const [workflow, setWorkflow] = useState('');
  const [history, setHistory] = useState<DeployRecord[]>([]);
  const [envFiles, setEnvFiles] = useState<{ path: string; keys: string[] }[]>([]);
  const [envKey, setEnvKey] = useState('');
  const [envValue, setEnvValue] = useState('');
  const [envFile, setEnvFile] = useState('.env.local');
  const [busy, setBusy] = useState('');
  const [output, setOutput] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [v, r, h, e] = await Promise.all([
        client.vercelStatus().catch(() => null),
        client.renderStatus().catch(() => null),
        client.deployHistory().catch(() => []),
        client.envFiles().catch(() => []),
      ]);
      setVercel(v as never);
      setRender(r as never);
      setHistory(Array.isArray(h) ? h : []);
      setEnvFiles(Array.isArray(e) ? e : []);
    } catch { /* keep */ }
  }, [client]);

  useEffect(() => { void refresh(); }, [refresh]);

  const loadGh = async () => {
    if (!ghOwner.trim() || !ghRepo.trim()) { notify('Enter owner and repo.'); return; }
    setBusy('gh');
    try {
      const r = await client.ghActions(ghOwner.trim(), ghRepo.trim());
      setGh(r as never);
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const dispatch = async () => {
    if (!workflow.trim()) { notify('Enter a workflow file (e.g. ci.yml).'); return; }
    setBusy('dispatch');
    try {
      const r = await client.ghDispatch(ghOwner.trim(), ghRepo.trim(), workflow.trim());
      setOutput(r.output);
      notify(r.ok ? 'Workflow dispatched.' : 'Dispatch failed.');
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const record = async () => {
    setBusy('record');
    try {
      const approved = env === 'production' ? window.confirm(`Approve PRODUCTION deployment record for ${targetUrl || '(no URL)'}?`) : false;
      const r = await client.deployRecord({
        provider: 'manual', target: targetUrl || '(local)', environment: env, status: 'recorded', approved,
      });
      notify(`Recorded (${r.id}).`);
      await refresh();
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const rollback = async (id: string) => {
    setBusy('rollback');
    try {
      const r = await client.deployRollback(id);
      setOutput(r.output);
      notify('Rollback guidance loaded.');
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const saveEnv = async () => {
    if (!envKey.trim()) return;
    setBusy('env');
    try {
      const r = await client.envSet(envFile, envKey.trim(), envValue);
      setOutput(r.output);
      setEnvValue('');
      notify('Environment variable saved (value hidden).');
      await refresh();
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  return (
    <div>
      <p className="muted" style={{ fontSize: 10 }}>
        <ShieldAlert size={11} /> Tokens live only in the agent env (<code>VERCEL_TOKEN</code>, <code>RENDER_API_KEY</code>, <code>GITHUB_TOKEN</code>) — never in this browser or source.
      </p>

      <h5>Providers</h5>
      <div className="tool-row"><span>Vercel</span><small>{vercel ? (vercel.configured ? `${vercel.deployments.length} deployment(s)` : vercel.detail) : '…'}</small></div>
      {vercel?.configured && vercel.deployments.slice(0, 5).map((d) => (
        <div key={d.id} className="tool-row"><span>{d.url}</span><small>{d.state}</small></div>
      ))}
      <div className="tool-row"><span>Render</span><small>{render ? (render.configured ? `${render.services.length} service(s)` : render.detail) : '…'}</small></div>

      <h5>GitHub Actions</h5>
      <div className="form-inline" style={{ marginBottom: 6 }}>
        <input value={ghOwner} onChange={(e) => setGhOwner(e.target.value)} placeholder="owner" aria-label="GitHub owner" />
        <input value={ghRepo} onChange={(e) => setGhRepo(e.target.value)} placeholder="repo" aria-label="GitHub repo" />
        <button className="btn secondary small" onClick={() => void loadGh()} disabled={busy !== ''}>Load runs</button>
      </div>
      {gh && (
        gh.configured ? (gh.runs.length === 0
          ? <p className="muted" style={{ fontSize: 10 }}>No workflow runs found.</p>
          : gh.runs.slice(0, 6).map((r) => <div key={r.id} className="tool-row"><span>{r.name}</span><small>{r.conclusion || r.status}</small></div>))
        : <p className="muted" style={{ fontSize: 10 }}>{gh.detail}</p>
      )}
      <div className="form-inline" style={{ marginTop: 8 }}>
        <input value={workflow} onChange={(e) => setWorkflow(e.target.value)} placeholder="workflow file, e.g. ci.yml" aria-label="Workflow file" />
        <button className="btn primary small" onClick={() => void dispatch()} disabled={busy !== '' || !workflow.trim()}><Rocket size={12} /> Dispatch</button>
      </div>

      <h5>Environments & domains</h5>
      <div className="form-inline" style={{ marginBottom: 6 }}>
        <select value={env} onChange={(e) => setEnv(e.target.value as never)} aria-label="Environment">
          <option>development</option><option>staging</option><option>production</option>
        </select>
        <input value={targetUrl} onChange={(e) => setTargetUrl(e.target.value)} placeholder="https://app.example.com" aria-label="Deployment URL or domain" />
        <button className="btn secondary small" onClick={() => void record()} disabled={busy !== ''}><SquareTerminal size={12} /> Record deploy</button>
      </div>
      {env === 'production' && <p className="sql-error" style={{ marginTop: 2 }}>Production records require explicit approval — you will be asked to confirm.</p>}

      <h5>Environment variables</h5>
      {envFiles.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No .env* files in this folder.</p> : envFiles.map((f) => (
        <div key={f.path} className="tool-row"><span>{f.path}</span><small>{f.keys.join(', ') || '(empty)'}</small></div>
      ))}
      <div className="form-inline" style={{ marginTop: 8 }}>
        <select value={envFile} onChange={(e) => setEnvFile(e.target.value)} aria-label="Env file" style={{ maxWidth: 130 }}>
          <option>.env.local</option><option>.env.development</option><option>.env.staging</option><option>.env.production</option><option>.env</option>
        </select>
        <input value={envKey} onChange={(e) => setEnvKey(e.target.value)} placeholder="KEY_NAME" aria-label="Env key" />
        <input type="password" value={envValue} onChange={(e) => setEnvValue(e.target.value)} placeholder="value (hidden)" aria-label="Env value" />
        <button className="btn secondary small" onClick={() => void saveEnv()} disabled={busy !== '' || !envKey.trim()}>Save</button>
      </div>

      <h5>Deployment history</h5>
      {history.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No deployments recorded in this agent session.</p> : history.map((h) => (
        <div key={h.id} className="tool-row">
          <span>{h.environment} · {h.provider} · {h.status}</span>
          <span className="row-actions">
            <Globe size={11} /><small>{h.url || h.target}</small>
            <button className="btn secondary small" onClick={() => void rollback(h.id)} disabled={busy !== ''}><RotateCcw size={11} /> Rollback</button>
          </span>
        </div>
      ))}
      {output && <pre className="sol-output">{output.slice(-3000)}</pre>}
      <p className="muted" style={{ fontSize: 9 }}>Rollback guidance is provider-specific (Vercel promote / Render rollback / Actions re-run) — the agent records targets and explains the exact next step; production changes always need your approval.</p>
      <p className="muted" style={{ fontSize: 9 }}><CheckCircle2 size={11} /> Test in development first — production wiring is gated behind approval.</p>
    </div>
  );
}
