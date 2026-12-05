import React, { useState } from 'react';
import { Database, Play, Server } from 'lucide-react';
import { toastText } from '../components/ui';
import type { Notify } from '../pages/types';

export type SqlConn = { name: string; server: string; database: string;};
export type SqlBridge = {
  runSql: (connectionString: string, sql: string) => Promise<{ ok: boolean; columns: string[]; rows: Record<string, unknown>[]; error?: string }>;
};

const TEMPLATES = [
  { label: 'List tables', sql: "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME;" },
  { label: 'Top 10 rows (first table)', sql: 'SELECT TOP 10 * FROM dbo.YourTable;' },
  { label: 'Server version', sql: 'SELECT @@VERSION AS Version, DB_NAME() AS DatabaseName;' },
];

export function SqlPanel({ bridge, notify }: { bridge?: SqlBridge; notify: Notify }) {
  const [connStr, setConnStr] = useState('');
  const [sql, setSql] = useState(TEMPLATES[0].sql);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ columns: string[]; rows: Record<string, unknown>[] } | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<SqlConn[]>(() => {
    try { return JSON.parse(localStorage.getItem('md1106-sql-conns') || '[]') as SqlConn[]; } catch { return []; }
  });

  const saveConn = () => {
    if (!connStr.trim()) return;
    const name = window.prompt('Connection name:', 'SQL Server (local)') || '';
    if (!name.trim()) return;
    const next = [...saved.filter((c) => c.name !== name.trim()), { name: name.trim(), server: connStr.trim().slice(0, 60), database: '(stored locally)' }];
    setSaved(next);
    try { localStorage.setItem('md1106-sql-conns', JSON.stringify(next)); } catch { /* ignore */ }
    notify('Connection saved (details stay in this browser only).');
  };

  const run = async () => {
    if (!bridge) { notify('SQL execution needs the agent SQL bridge (sqlcmd). See IDE_NOTES.'); return; }
    if (!connStr.trim() || !sql.trim()) return;
    setBusy(true); setError(''); setResult(null);
    try {
      const r = await bridge.runSql(connStr.trim(), sql);
      if (!r.ok) setError(r.error || 'Query failed.');
      else setResult({ columns: r.columns, rows: r.rows });
    } catch (e) { setError(toastText(e)); } finally { setBusy(false); }
  };

  return (
    <div className="ide-side-body">
      <div className="ide-side-title">SQL SERVER <Database size={14} /></div>
      <label style={{ fontSize: 10, fontWeight: 600, color: '#344b37' }}>
        Connection string
        <input value={connStr} onChange={(e) => setConnStr(e.target.value)} placeholder="Server=localhost;Database=AppDb;Trusted_Connection=True;TrustServerCertificate=True" style={{ width: '100%', marginTop: 5, border: '1px solid #d4e2d1', borderRadius: 7, padding: 9, fontSize: 11, boxSizing: 'border-box' }} />
      </label>
      <p className="muted" style={{ fontSize: 9 }}>Stored only in this browser. Prefer Windows Authentication on your own PC. Never paste production secrets.</p>
      {saved.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <b style={{ fontSize: 10 }}>Saved connections</b>
          {saved.map((c) => <div key={c.name} className="tool-row"><span><Server size={11} /> {c.name}</span><small>{c.server}</small></div>)}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <button className="btn secondary small" onClick={saveConn}>Save connection</button>
      </div>
      <h5>Query</h5>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        {TEMPLATES.map((t) => <button key={t.label} className="chip" onClick={() => setSql(t.sql)}>{t.label}</button>)}
      </div>
      <textarea value={sql} onChange={(e) => setSql(e.target.value)} rows={6} spellCheck={false}
        style={{ width: '100%', border: '1px solid #d4e2d1', borderRadius: 7, padding: 9, fontSize: 11, fontFamily: "'Geist Mono', monospace", boxSizing: 'border-box' }} aria-label="SQL query" />
      <button className="btn primary small" style={{ marginTop: 8 }} onClick={() => void run()} disabled={busy || !connStr.trim()}>
        <Play size={13} /> {busy ? 'Running…' : 'Run query'}
      </button>
      {error && <p className="sql-error">{error}</p>}
      {result && (
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table>
            <thead><tr>{result.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>
              {result.rows.slice(0, 100).map((row, i) => (
                <tr key={i}>{result.columns.map((c) => <td key={c}>{String(row[c] ?? '')}</td>)}</tr>
              ))}
              {result.rows.length === 0 && <tr><td colSpan={Math.max(1, result.columns.length)} className="muted">No rows returned.</td></tr>}
            </tbody>
          </table>
          <p className="muted" style={{ fontSize: 9 }}>{result.rows.length} row(s)</p>
        </div>
      )}
      <p className="muted" style={{ fontSize: 9, marginTop: 8 }}>Execution goes through the local agent only when a SQL bridge (sqlcmd) is configured. See IDE_NOTES for setup.</p>
    </div>
  );
}
