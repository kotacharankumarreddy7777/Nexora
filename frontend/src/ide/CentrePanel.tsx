import React, { useCallback, useEffect, useState } from 'react';
import {
  Box, Container, Database, FileCode2, History, Layers, Loader2, Play, RefreshCw, Send,
  Server, Square, Trash2,
} from 'lucide-react';
import type { AgentClient, DbTable, DbColumn, SqlResult, DockerStatus, DockerContainer, DockerImage, HttpResponseData } from './agentClient';
import { toastText } from '../components/ui';
import type { Notify } from '../pages/types';

type Tab = 'database' | 'api' | 'docker';
type HistoryItem = { sql: string; at: string; ok: boolean };
type SavedRequest = { name: string; method: string; url: string };
type HttpHistoryItem = { method: string; url: string; status: number; at: string };

const HISTORY_KEY = 'md1106-sql-history';
const REQ_KEY = 'md1106-api-collections';
const ENV_KEY = 'md1106-api-environments';

function loadJson<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
}
function saveJson(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}

export function CentrePanel({ client, notify }: { client: AgentClient; notify: Notify }) {
  const [tab, setTab] = useState<Tab>('database');
  return (
    <div className="ide-side-body">
      <div className="ide-side-title">MANAGEMENT CENTRE</div>
      <div className="panel-tabs inline centre-tabs">
        <button className={tab === 'database' ? 'selected' : ''} onClick={() => setTab('database')}><Database size={13} /> Database</button>
        <button className={tab === 'api' ? 'selected' : ''} onClick={() => setTab('api')}><Send size={13} /> API</button>
        <button className={tab === 'docker' ? 'selected' : ''} onClick={() => setTab('docker')}><Container size={13} /> Docker</button>
      </div>
      {tab === 'database' && <DatabaseTab client={client} notify={notify} />}
      {tab === 'api' && <ApiTab client={client} notify={notify} />}
      {tab === 'docker' && <DockerTab client={client} notify={notify} />}
    </div>
  );
}

function DatabaseTab({ client, notify }: { client: AgentClient; notify: Notify }) {
  const [dbPath, setDbPath] = useState('workspace.db');
  const [tables, setTables] = useState<DbTable[]>([]);
  const [selected, setSelected] = useState('');
  const [columns, setColumns] = useState<DbColumn[]>([]);
  const [sql, setSql] = useState('SELECT * FROM projects LIMIT 10;');
  const [result, setResult] = useState<SqlResult | null>(null);
  const [busy, setBusy] = useState('');
  const [pg, setPg] = useState<{ available: boolean; detail: string; version: string } | null>(null);
  const [pgConn, setPgConn] = useState('');
  const [pgSql, setPgSql] = useState('SELECT 1 AS ok;');
  const [pgResult, setPgResult] = useState<SqlResult | null>(null);
  const [er, setEr] = useState<{ tables: { name: string; columns: DbColumn[] }[]; relations: { fromTable: string; fromColumn: string; toTable: string; toColumn: string }[] } | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>(() => loadJson<HistoryItem[]>(HISTORY_KEY, []));
  const [migrations, setMigrations] = useState<{ name: string; applied: boolean }[]>([]);
  const [migDir, setMigDir] = useState('migrations');
  const [confirmDestructive, setConfirmDestructive] = useState(false);

  const loadInfo = useCallback(async () => {
    setBusy('info');
    try {
      const info = await client.sqliteInfo(dbPath);
      setTables(info.tables || []);
      if (!info.exists) notify(`Database not found: ${dbPath}`);
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  }, [client, dbPath, notify]);

  const loadSchema = useCallback(async (table: string) => {
    setSelected(table);
    try { setColumns(await client.sqliteSchema(dbPath, table)); }
    catch (e) { notify(toastText(e)); setColumns([]); }
  }, [client, dbPath, notify]);

  const loadEr = useCallback(async () => {
    setBusy('er');
    try { setEr(await client.sqliteEr(dbPath)); }
    catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  }, [client, dbPath, notify]);

  const loadMigrations = useCallback(async () => {
    try { setMigrations(await client.migrations(migDir)); } catch { setMigrations([]); }
  }, [client, migDir]);

  const loadPg = useCallback(async () => {
    try { setPg(await client.pgProbe()); } catch { setPg(null); }
  }, [client]);

  useEffect(() => { void loadInfo(); void loadPg(); void loadMigrations(); }, [loadInfo, loadPg, loadMigrations]);

  const runQuery = async () => {
    const q = sql.trim();
    if (!q) return;
    const destructive = /\b(drop\s+table|truncate|delete\s+from\s+\w+\s*;?\s*$)/i.test(q);
    if (destructive && !window.confirm('This looks destructive (DROP/TRUNCATE/DELETE-all). Run it anyway?')) return;
    setBusy('query');
    try {
      const r = await client.sqliteQuery(dbPath, q, destructive && confirmDestructive);
      setResult(r);
      const item: HistoryItem = { sql: q, at: new Date().toLocaleTimeString(), ok: r.ok };
      setHistory((h) => { const next = [item, ...h].slice(0, 30); saveJson(HISTORY_KEY, next); return next; });
      if (!r.ok) notify(r.error || 'Query failed.');
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const runPg = async () => {
    if (!pgConn.trim()) { notify('Enter a PostgreSQL connection string first.'); return; }
    setBusy('pg');
    try {
      const r = await client.pgQuery(pgConn.trim(), pgSql, false);
      setPgResult(r);
      if (!r.ok) notify(r.error || 'PostgreSQL query failed.');
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const browseTable = (table: string) => {
    setSql(`SELECT * FROM ${table} LIMIT 50;`);
    void loadSchema(table);
  };

  return (
    <div>
      <div className="form-inline" style={{ marginBottom: 8 }}>
        <input value={dbPath} onChange={(e) => setDbPath(e.target.value)} placeholder="workspace.db" aria-label="SQLite database path" />
        <button className="btn secondary small" onClick={() => void loadInfo()} disabled={busy !== ''}><RefreshCw size={12} /> Open</button>
      </div>
      <div className="db-layout">
        <div className="db-tables">
          <b style={{ fontSize: 10 }}>Tables ({tables.length})</b>
          {tables.map((t) => (
            <button key={t.name} className={'db-table ' + (selected === t.name ? 'active' : '')} onClick={() => browseTable(t.name)}>
              <Layers size={12} /> {t.name}
            </button>
          ))}
          {tables.length === 0 && <p className="muted" style={{ fontSize: 10 }}>No tables (open a .db file first).</p>}
        </div>
        {selected && (
          <div className="db-schema">
            <b style={{ fontSize: 10 }}>{selected}</b>
            {columns.map((c) => (
              <div key={c.name} className="tool-row"><span>{c.pk ? 'PK ' : ''}{c.name}</span><small>{c.type}{c.notnull ? ' NOT NULL' : ''}</small></div>
            ))}
          </div>
        )}
      </div>

      <h5>SQL editor</h5>
      <textarea value={sql} onChange={(e) => setSql(e.target.value)} rows={4} spellCheck={false} className="sql-editor" aria-label="SQL query" />
      <label className="check-row" style={{ marginTop: 6 }}>
        <input type="checkbox" checked={confirmDestructive} onChange={(e) => setConfirmDestructive(e.target.checked)} />
        I confirm destructive statements are intended
      </label>
      <div className="sol-actions">
        <button className="btn primary small" onClick={() => void runQuery()} disabled={busy !== ''}><Play size={12} /> Run query</button>
        <button className="btn secondary small" onClick={() => void loadEr()} disabled={busy !== ''}>ER diagram</button>
      </div>
      {result && (
        result.ok ? (
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table>
              <thead><tr>{result.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>
                {result.rows.slice(0, 100).map((row, i) => (
                  <tr key={i}>{result.columns.map((c) => <td key={c}>{String(row[c] ?? '')}</td>)}</tr>
                ))}
                {result.rows.length === 0 && <tr><td colSpan={Math.max(1, result.columns.length)} className="muted">No rows.</td></tr>}
              </tbody>
            </table>
            <p className="muted" style={{ fontSize: 9 }}>{result.rows.length} row(s)</p>
          </div>
        ) : <p className="sql-error">{result.error}</p>
      )}

      {er && (
        <div className="er-box">
          <b>ER diagram</b>
          {er.tables.map((t) => (
            <div key={t.name} className="er-table">
              <span>{t.name}</span>
              <small>{t.columns.map((c) => `${c.pk ? 'PK ' : ''}${c.name}`).join(', ')}</small>
            </div>
          ))}
          {er.relations.length > 0 && <p className="muted" style={{ fontSize: 9 }}>Relations: {er.relations.map((r) => `${r.fromTable}.${r.fromColumn} -> ${r.toTable}.${r.toColumn}`).join('; ')}</p>}
        </div>
      )}

      <h5>Query history</h5>
      {history.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No queries yet.</p> : (
        <div className="history-list">
          {history.slice(0, 10).map((h, i) => (
            <button key={i} className="history-item" onClick={() => setSql(h.sql)} title={h.sql}>
              <span>{h.ok ? '✓' : '✗'} {h.sql.slice(0, 70)}</span><small>{h.at}</small>
            </button>
          ))}
          <button className="btn secondary small" onClick={() => { setHistory([]); saveJson(HISTORY_KEY, []); }}><Trash2 size={12} /> Clear</button>
        </div>
      )}

      <h5>PostgreSQL</h5>
      {pg ? (
        pg.available
          ? <p className="sol-status">psql available — {pg.version}</p>
          : <p className="muted" style={{ fontSize: 10 }}><Server size={11} /> {pg.detail} A PostgreSQL server process is listening on 5432 here, but the client tools are missing.</p>
      ) : <p className="muted" style={{ fontSize: 10 }}>Probing…</p>}
      <input value={pgConn} onChange={(e) => setPgConn(e.target.value)} placeholder="postgresql://user:pass@localhost:5432/db (kept only in this panel)" aria-label="PostgreSQL connection string" style={{ width: '100%', boxSizing: 'border-box', marginTop: 6 }} type="password" />
      <textarea value={pgSql} onChange={(e) => setPgSql(e.target.value)} rows={2} spellCheck={false} className="sql-editor" style={{ marginTop: 6 }} aria-label="PostgreSQL SQL" />
      <button className="btn secondary small" style={{ marginTop: 6 }} onClick={() => void runPg()} disabled={busy !== '' || !pgConn.trim()}><Play size={12} /> Run PostgreSQL query</button>
      {pgResult && (pgResult.ok
        ? <p className="sol-status">{pgResult.rows.length} row(s): {JSON.stringify(pgResult.rows[0] || {})}</p>
        : <p className="sql-error">{pgResult.error}</p>)}

      <h5>Migrations</h5>
      <div className="form-inline" style={{ marginBottom: 6 }}>
        <input value={migDir} onChange={(e) => setMigDir(e.target.value)} placeholder="migrations" aria-label="Migrations folder" />
        <button className="btn secondary small" onClick={() => void loadMigrations()}>List</button>
      </div>
      {migrations.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No .sql migrations in {migDir}.</p> : migrations.map((m) => (
        <div key={m.name} className="tool-row">
          <span>{m.applied ? '✓' : '·'} {m.name}</span>
          {!m.applied && <button className="btn secondary small" onClick={() => void (async () => { try { const r = await client.applyMigration(migDir, m.name); notify(r.output); await loadMigrations(); } catch (e) { notify(toastText(e)); } })()}>Mark applied</button>}
        </div>
      ))}
      <p className="muted" style={{ fontSize: 9 }}>Production credentials: connection strings stay in this browser panel / agent env — never in source or the PWA cache.</p>
    </div>
  );
}

function ApiTab({ client, notify }: { client: AgentClient; notify: Notify }) {
  const [method, setMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'>('GET');
  const [url, setUrl] = useState('http://127.0.0.1:8000/health');
  const [headersText, setHeadersText] = useState('Content-Type: application/json');
  const [bodyText, setBodyText] = useState('');
  const [authType, setAuthType] = useState<'none' | 'bearer' | 'basic'>('none');
  const [authToken, setAuthToken] = useState('');
  const [response, setResponse] = useState<HttpResponseData | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<HttpHistoryItem[]>([]);
  const [collections, setCollections] = useState<SavedRequest[]>(() => loadJson<SavedRequest[]>(REQ_KEY, []));
  const [environments, setEnvironments] = useState<Record<string, string>>(() => loadJson<Record<string, string>>(ENV_KEY, { local: 'http://127.0.0.1:8000' }));
  const [envName, setEnvName] = useState('local');
  const [openApiUrl, setOpenApiUrl] = useState('http://127.0.0.1:8000/openapi.json');
  const [openApiText, setOpenApiText] = useState('');

  const applyEnv = (name: string) => {
    setEnvName(name);
    const base = environments[name];
    if (base && url.startsWith('http')) {
      try {
        const u = new URL(url);
        const b = new URL(base);
        u.protocol = b.protocol; u.host = b.host;
        setUrl(u.toString());
      } catch { /* keep url */ }
    }
  };

  const parseHeaders = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const line of headersText.split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx > 0) out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
    return out;
  };

  const send = async () => {
    setBusy(true); setResponse(null);
    try {
      const r = await client.httpRequest({
        method, url: url.trim(),
        headers: parseHeaders(),
        body: bodyText || undefined,
        auth: authType === 'bearer' ? { type: 'bearer', token: authToken } : authType === 'basic' ? { type: 'basic', username: authToken.split(':')[0], password: authToken.split(':').slice(1).join(':') } : { type: 'none' },
      });
      setResponse(r);
      setHistory((h) => [{ method, url: url.trim(), status: r.status, at: new Date().toLocaleTimeString() }, ...h].slice(0, 20));
      notify(r.ok ? `HTTP ${r.status} in ${r.durationMs}ms` : `HTTP ${r.status}${r.error ? ` — ${r.error}` : ''}`);
    } catch (e) { notify(toastText(e)); } finally { setBusy(false); }
  };

  const saveRequest = () => {
    const name = window.prompt('Save request as:', `${method} ${url}`) || '';
    if (!name.trim()) return;
    const next = [{ name: name.trim(), method, url: url.trim() }, ...collections].slice(0, 30);
    setCollections(next); saveJson(REQ_KEY, next);
    notify('Request saved to collection.');
  };

  const loadOpenApi = async () => {
    setBusy(true); setOpenApiText('');
    try {
      const r = await client.httpRequest({ method: 'GET', url: openApiUrl.trim() });
      if (!r.ok) { setOpenApiText(`Failed (${r.status}): ${r.body.slice(0, 800)}`); return; }
      try {
        const spec = JSON.parse(r.body) as { info?: { title?: string; version?: string }; paths?: Record<string, Record<string, unknown>> };
        const paths = Object.entries(spec.paths || {}).map(([p, ops]) => `${p} [${Object.keys(ops).join(', ').toUpperCase()}]`).join('\n');
        setOpenApiText(`${spec.info?.title || 'API'} v${spec.info?.version || ''}\n\n${paths}`);
      } catch { setOpenApiText(r.body.slice(0, 3000)); }
    } catch (e) { setOpenApiText(toastText(e)); } finally { setBusy(false); }
  };

  let prettyBody = response?.body || '';
  try { prettyBody = JSON.stringify(JSON.parse(prettyBody), null, 2); } catch { /* raw */ }

  return (
    <div>
      <div className="form-inline" style={{ marginBottom: 6 }}>
        <select value={envName} onChange={(e) => applyEnv(e.target.value)} aria-label="API environment">
          {Object.keys(environments).map((n) => <option key={n}>{n}</option>)}
        </select>
        <button className="btn secondary small" onClick={() => {
          const name = window.prompt('New environment name:') || '';
          const base = window.prompt('Base URL (e.g. http://127.0.0.1:8000):') || '';
          if (name.trim() && base.trim()) { const next = { ...environments, [name.trim()]: base.trim() }; setEnvironments(next); saveJson(ENV_KEY, next); }
        }}>+ Env</button>
        <button className="btn secondary small" onClick={saveRequest}><FileCode2 size={12} /> Save request</button>
      </div>

      <div className="form-inline" style={{ marginBottom: 6 }}>
        <select value={method} onChange={(e) => setMethod(e.target.value as never)} aria-label="HTTP method" style={{ maxWidth: 110 }}>
          {(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const).map((m) => <option key={m}>{m}</option>)}
        </select>
        <input value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Request URL" />
        <button className="btn primary small" onClick={() => void send()} disabled={busy || !url.trim()}>{busy ? 'Sending…' : 'Send'}</button>
      </div>

      <label style={{ fontSize: 10, fontWeight: 600, color: '#344b37' }}>Headers (one per line)
        <textarea value={headersText} onChange={(e) => setHeadersText(e.target.value)} rows={2} className="sql-editor" aria-label="Request headers" />
      </label>
      <div className="form-inline" style={{ margin: '8px 0' }}>
        <select value={authType} onChange={(e) => setAuthType(e.target.value as never)} aria-label="Auth type" style={{ maxWidth: 130 }}>
          <option value="none">No auth</option><option value="bearer">Bearer token</option><option value="basic">Basic (user:pass)</option>
        </select>
        {authType !== 'none' && <input type="password" value={authToken} onChange={(e) => setAuthToken(e.target.value)} placeholder={authType === 'bearer' ? 'Token' : 'user:password'} aria-label="Auth credential" />}
      </div>
      <label style={{ fontSize: 10, fontWeight: 600, color: '#344b37' }}>Body
        <textarea value={bodyText} onChange={(e) => setBodyText(e.target.value)} rows={3} className="sql-editor" aria-label="Request body" placeholder={'{"name":"value"}'} />
      </label>

      {response && (
        <div style={{ marginTop: 10 }}>
          <p className={'sol-status ' + (response.ok ? '' : 'warn')}>HTTP {response.status} {response.statusText} · {response.durationMs}ms</p>
          <pre className="sol-output">{prettyBody.slice(0, 3000)}</pre>
          <details style={{ marginTop: 6 }}>
            <summary style={{ fontSize: 10, cursor: 'pointer' }}>Response headers</summary>
            <pre className="sol-output">{Object.entries(response.headers).map(([k, v]) => `${k}: ${v}`).join('\n')}</pre>
          </details>
        </div>
      )}

      <h5><History size={12} /> Request history</h5>
      {history.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No requests sent yet.</p> : history.map((h, i) => (
        <button key={i} className="history-item" onClick={() => { setMethod(h.method as never); setUrl(h.url); }}>
          <span>{h.method} {h.url}</span><small>{h.status} · {h.at}</small>
        </button>
      ))}

      <h5>Collections</h5>
      {collections.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>Save requests above to build a collection.</p> : collections.map((c, i) => (
        <div key={i} className="tool-row">
          <span>{c.method} {c.name}</span>
          <span className="row-actions">
            <button className="btn secondary small" onClick={() => { setMethod(c.method as never); setUrl(c.url); }}>Load</button>
            <button className="btn danger small" onClick={() => { const next = collections.filter((_, x) => x !== i); setCollections(next); saveJson(REQ_KEY, next); }}><Trash2 size={11} /></button>
          </span>
        </div>
      ))}

      <h5>OpenAPI / Swagger</h5>
      <div className="form-inline">
        <input value={openApiUrl} onChange={(e) => setOpenApiUrl(e.target.value)} aria-label="OpenAPI URL" />
        <button className="btn secondary small" onClick={() => void loadOpenApi()} disabled={busy}>Load spec</button>
      </div>
      {openApiText && <pre className="sol-output" style={{ marginTop: 8 }}>{openApiText.slice(0, 3500)}</pre>}
      <p className="muted" style={{ fontSize: 9 }}>Full interactive Swagger UI: open <code>{openApiUrl.replace(/openapi\.json$/, 'docs')}</code> in the browser. Requests are proxied by the local agent; credentials never enter frontend source.</p>
    </div>
  );
}

function DockerTab({ client, notify }: { client: AgentClient; notify: Notify }) {
  const [status, setStatus] = useState<DockerStatus | null>(null);
  const [containers, setContainers] = useState<DockerContainer[]>([]);
  const [images, setImages] = useState<DockerImage[]>([]);
  const [logs, setLogs] = useState('');
  const [logsFor, setLogsFor] = useState('');
  const [busy, setBusy] = useState('');
  const [composeFile, setComposeFile] = useState('docker-compose.yml');
  const [composeOut, setComposeOut] = useState('');

  const refresh = useCallback(async () => {
    setBusy('load');
    try {
      const st = await client.dockerStatus();
      setStatus(st);
      if (st.daemonUp) {
        const [cs, im] = await Promise.all([client.dockerContainers().catch(() => []), client.dockerImages().catch(() => [])]);
        setContainers(Array.isArray(cs) ? cs : []);
        setImages(Array.isArray(im) ? im : []);
      } else { setContainers([]); setImages([]); }
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  }, [client, notify]);

  useEffect(() => { void refresh(); }, [refresh]);

  const act = async (label: string, fn: () => Promise<{ ok: boolean; output: string }>) => {
    setBusy(label);
    try {
      const r = await fn();
      notify(r.ok ? `${label} done.` : `${label} failed.`);
      if (!r.ok) setComposeOut(r.output);
      await refresh();
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const showLogs = async (id: string) => {
    setBusy('logs'); setLogsFor(id);
    try { setLogs(await client.dockerLogs(id)); }
    catch (e) { setLogs(toastText(e)); } finally { setBusy(''); }
  };

  const compose = async (action: 'up' | 'down' | 'ps') => {
    setBusy('compose');
    try {
      const r = await client.dockerCompose(composeFile, action);
      setComposeOut(r.output || (r.ok ? 'done' : 'failed'));
      notify(r.ok ? `Compose ${action} done.` : `Compose ${action} failed.`);
      await refresh();
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  return (
    <div>
      <div className="sol-head">
        <b>Docker</b>
        <button className="icon-btn" title="Refresh" aria-label="Refresh Docker" onClick={() => void refresh()}><RefreshCw size={13} /></button>
      </div>
      {status ? (
        <div className="git-sync-card">
          <div className="sol-row"><span>CLI</span><b>{status.installed ? status.version : 'not found'}</b></div>
          <div className="sol-row"><span>Compose</span><b>{status.composeVersion || '—'}</b></div>
          <div className="sol-row"><span>Daemon</span><b>{status.daemonUp ? 'Running' : 'Not running'}</b></div>
          {!status.daemonUp && <p className="muted" style={{ fontSize: 10 }}>{status.detail}</p>}
        </div>
      ) : <p className="muted" style={{ fontSize: 10 }}>Checking Docker…</p>}

      {status?.daemonUp ? (
        <>
          <h5>Containers ({containers.length})</h5>
          {containers.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No containers (including stopped).</p> : containers.map((c) => (
            <div key={c.id} className="docker-row">
              <Box size={13} />
              <div className="docker-info">
                <b>{c.name}</b><small>{c.image} · {c.status}{c.ports ? ` · ${c.ports}` : ''}</small>
              </div>
              <span className="row-actions">
                <button className="btn secondary small" onClick={() => void act('start', () => client.dockerAction('start', c.id))} disabled={busy !== ''}><Play size={11} /></button>
                <button className="btn secondary small" onClick={() => void act('stop', () => client.dockerAction('stop', c.id))} disabled={busy !== ''}><Square size={11} /></button>
                <button className="btn secondary small" onClick={() => void showLogs(c.id)} disabled={busy !== ''}>Logs</button>
              </span>
            </div>
          ))}
          {busy === 'logs' && logsFor && <p className="muted" style={{ fontSize: 10 }}><Loader2 size={11} className="spin" /> Loading logs…</p>}
          {logs && <pre className="sol-output">{logs.slice(-3000)}</pre>}

          <h5>Images ({images.length})</h5>
          {images.slice(0, 20).map((im) => (
            <div key={im.id + im.tag} className="tool-row"><span>{im.repository}:{im.tag}</span><small>{im.size}</small></div>
          ))}
          {images.length === 0 && <p className="muted" style={{ fontSize: 10 }}>No images.</p>}

          <h5>Docker Compose</h5>
          <div className="form-inline" style={{ marginBottom: 8 }}>
            <input value={composeFile} onChange={(e) => setComposeFile(e.target.value)} aria-label="Compose file" />
          </div>
          <div className="sol-actions">
            <button className="btn primary small" onClick={() => void compose('up')} disabled={busy !== ''}><Play size={12} /> Up</button>
            <button className="btn secondary small" onClick={() => void compose('ps')} disabled={busy !== ''}>Ps</button>
            <button className="btn danger small" onClick={() => { if (window.confirm('docker compose down? Containers stop; volumes kept by default.')) void compose('down'); }} disabled={busy !== ''}><Square size={12} /> Down</button>
          </div>
          {composeOut && <pre className="sol-output">{composeOut.slice(-3000)}</pre>}
        </>
      ) : (
        <p className="muted" style={{ fontSize: 10 }}>Start Docker Desktop, then Refresh. Container/image/log actions appear here when the daemon is up.</p>
      )}
    </div>
  );
}
