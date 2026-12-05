import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Box, CheckCircle2, Hammer, Loader2, Package, Play, RefreshCw, Rocket, Square, Trash2 } from 'lucide-react';
import type { AgentClient, SolutionInfo, ProjectInfo, LaunchProfile, BuildDiagnostic, TestCaseResult, SdkInfo } from './agentClient';
import { toastText } from '../components/ui';
import type { Notify } from '../pages/types';

export type DotnetBridge = {
  solution: () => Promise<{ solution: SolutionInfo | null; projects: string[] }>;
  projectInfo: (path?: string) => Promise<ProjectInfo>;
  sdks: () => Promise<{ sdks: SdkInfo[]; workloads: string[]; debugger: { name: string; found: boolean; path: string } }>;
  launchProfiles: () => Promise<{ profiles: LaunchProfile[]; path: string | null }>;
  packages: (path?: string) => Promise<{ id: string; version: string }[]>;
  build: (action: 'build' | 'rebuild' | 'clean' | 'restore', target?: string, project?: string) => Promise<{ ok: boolean; stdout: string; stderr: string; diagnostics: BuildDiagnostic[]; durationMs: number }>;
  test: (target?: string) => Promise<{ ok: boolean; stdout: string; stderr: string; tests: TestCaseResult[] }>;
  run: (profile?: string, project?: string) => Promise<{ ok: boolean; process: { id: string }; profile: string }>;
  addPackage: (id: string, version?: string, project?: string) => Promise<{ ok: boolean; stdout: string; stderr: string }>;
  debugProbe: () => Promise<{ ok: boolean; debugger: { name: string; found: boolean; path: string } }>;
};

export function SolutionExplorer({ bridge, notify, onOpenFile }: {
  bridge: DotnetBridge;
  notify: Notify;
  onOpenFile: (path: string) => void;
}) {
  const [solution, setSolution] = useState<SolutionInfo | null>(null);
  const [projects, setProjects] = useState<string[]>([]);
  const [selected, setSelected] = useState('');
  const [info, setInfo] = useState<ProjectInfo | null>(null);
  const [profiles, setProfiles] = useState<LaunchProfile[]>([]);
  const [sdks, setSdks] = useState<SdkInfo[]>([]);
  const [workloads, setWorkloads] = useState<string[]>([]);
  const [dbg, setDbg] = useState<{ name: string; found: boolean; path: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [pkgId, setPkgId] = useState('');
  const [pkgVer, setPkgVer] = useState('');
  const [output, setOutput] = useState('');
  const [diagnostics, setDiagnostics] = useState<BuildDiagnostic[]>([]);
  const [tests, setTests] = useState<TestCaseResult[]>([]);
  const [buildStatus, setBuildStatus] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sol, sdkRes, launch] = await Promise.all([
        bridge.solution().catch(() => ({ solution: null, projects: [] })),
        bridge.sdks().catch(() => ({ sdks: [], workloads: [], debugger: { name: '', found: false, path: '' } })),
        bridge.launchProfiles().catch(() => ({ profiles: [] as LaunchProfile[], path: null })),
      ]);
      setSolution(sol.solution);
      setProjects(sol.projects);
      setSdks(sdkRes.sdks);
      setWorkloads(sdkRes.workloads);
      setDbg(sdkRes.debugger);
      setProfiles(launch.profiles);
      const first = sol.projects[0] || '';
      setSelected(first);
      if (first) {
        try { setInfo(await bridge.projectInfo(first)); } catch { setInfo(null); }
      } else setInfo(null);
    } catch (e) { notify(toastText(e)); } finally { setLoading(false); }
  }, [bridge, notify]);

  useEffect(() => { void load(); }, [load]);

  const pickProject = async (path: string) => {
    setSelected(path);
    try { setInfo(await bridge.projectInfo(path)); } catch (e) { notify(toastText(e)); }
    try { const l = await bridge.launchProfiles(); setProfiles(l.profiles); } catch { /* ignore */ }
  };

  const doBuild = async (action: 'build' | 'rebuild' | 'clean' | 'restore') => {
    setBusy(action); setBuildStatus('');
    try {
      const r = await bridge.build(action, undefined, selected || undefined);
      setOutput((r.stdout || '') + '\n' + (r.stderr || ''));
      setDiagnostics(r.diagnostics || []);
      setBuildStatus(r.ok ? `Build succeeded (${(r.durationMs / 1000).toFixed(1)}s)` : 'Build failed — see Error List');
      notify(r.ok ? 'Build succeeded.' : 'Build failed. Check the Error List.');
      if (r.ok && selected) { try { setInfo(await bridge.projectInfo(selected)); } catch { /* ignore */ } }
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const doTest = async () => {
    setBusy('test');
    try {
      const r = await bridge.test();
      setTests(r.tests || []);
      setOutput((r.stdout || '') + '\n' + (r.stderr || ''));
      notify(r.ok ? 'Tests passed.' : 'Tests finished with failures.');
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const doRun = async (profile?: string) => {
    setBusy('run');
    try {
      const r = await bridge.run(profile, selected || undefined);
      notify(`Running (${r.process.id.slice(-6)})${profile ? ` — ${profile}` : ''}`);
      setOutput((o) => o + `\n[dotnet run] ${r.process.id}`);
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const doAdd = async () => {
    if (!pkgId.trim()) return;
    setBusy('pkg');
    try {
      const r = await bridge.addPackage(pkgId.trim(), pkgVer.trim() || undefined, selected || undefined);
      setOutput((r.stdout || '') + '\n' + (r.stderr || ''));
      notify(r.ok ? `Package ${pkgId} added.` : 'Package add failed.');
      if (selected) { try { setInfo(await bridge.projectInfo(selected)); } catch { /* ignore */ } }
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const doDebug = async () => {
    setBusy('debug');
    try {
      const r = await bridge.debugProbe();
      setDbg(r.debugger);
      notify(r.debugger.found ? `Debugger: ${r.debugger.name}` : 'No .NET debugger found.');
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const projectKind = (p: ProjectInfo | null) => {
    if (!p) return '';
    const sdk = p.sdk;
    if (sdk.includes('.Web')) return 'ASP.NET Core (Web SDK)';
    if (sdk.includes('MAUI')) return '.NET MAUI';
    if (sdk.includes('WindowsDesktop') || p.outputType === 'WinExe') return 'Windows Desktop (WinForms/WPF)';
    if (sdk.includes('Razor')) return 'Razor SDK';
    return '.NET library/console';
  };

  return (
    <div className="ide-side-body">
      <div className="ide-side-title">SOLUTION EXPLORER</div>
      {loading ? <p className="muted" style={{ fontSize: 10 }}>Inspecting solution…</p> : (
        <>
          <div className="sol-head">
            <b>{solution?.name || 'No solution file'}</b>
            <button className="icon-btn" title="Refresh" aria-label="Refresh solution" onClick={() => void load()}><RefreshCw size={13} /></button>
          </div>
          {projects.length === 0 ? (
            <p className="muted" style={{ fontSize: 10 }}>No .csproj found in this folder. Open a .NET solution folder (or a project folder) to use these tools.</p>
          ) : (
            <div className="sol-projects">
              {projects.map((p) => (
                <button key={p} className={'sol-project ' + (selected === p ? 'active' : '')} onClick={() => void pickProject(p)}>
                  <Box size={13} /><span>{p.split('/').pop()?.replace(/\.csproj$/i, '')}</span><small>{p}</small>
                </button>
              ))}
            </div>
          )}

          {info && (
            <div className="sol-card">
              <div className="sol-row"><span>Type</span><b>{projectKind(info)}</b></div>
              <div className="sol-row"><span>SDK</span><b>{info.sdk || '—'}</b></div>
              <div className="sol-row"><span>Target</span><b>{info.targetFramework || '—'}</b></div>
              <div className="sol-row"><span>Output</span><b>{info.outputType}</b></div>
              <div className="sol-row"><span>Nullable / Usings</span><b>{info.nullable} / {info.implicitUsings}</b></div>
              <button className="btn secondary small" onClick={() => onOpenFile(info.path)}>Open .csproj in editor</button>
            </div>
          )}

          <h5>Build</h5>
          <div className="sol-actions">
            <button className="btn primary small" onClick={() => void doBuild('build')} disabled={busy !== ''}><Hammer size={13} /> {busy === 'build' ? 'Building…' : 'Build'}</button>
            <button className="btn secondary small" onClick={() => void doBuild('rebuild')} disabled={busy !== ''}>Rebuild</button>
            <button className="btn secondary small" onClick={() => void doBuild('clean')} disabled={busy !== ''}><Trash2 size={13} /> Clean</button>
            <button className="btn secondary small" onClick={() => void doBuild('restore')} disabled={busy !== ''}>Restore</button>
          </div>
          {buildStatus && <p className="sol-status">{buildStatus}</p>}
          {diagnostics.length > 0 && (
            <div className="error-list">
              <b>Error List ({diagnostics.filter((d) => d.severity === 'error').length} errors)</b>
              {diagnostics.slice(0, 30).map((d, i) => (
                <button key={i} className="error-item" onClick={() => onOpenFile(d.file.split(/\\/g).join('/'))} title={d.message}>
                  {d.severity === 'error' ? <AlertTriangle size={12} className="err-ico" /> : <CheckCircle2 size={12} className="warn-ico" />}
                  <span>{d.code} {d.message}</span>
                  <small>{d.file.split(/[\\/]/).pop()}:{d.line}</small>
                </button>
              ))}
            </div>
          )}

          <h5>Run configurations</h5>
          {profiles.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No launch profiles (Properties/launchSettings.json).</p> : profiles.map((p) => (
            <div key={p.name} className="launch-row">
              <div><b>{p.name}</b><small>{p.applicationUrl || p.commandName}</small></div>
              <span className="row-actions">
                <button className="btn primary small" onClick={() => void doRun(p.name)} disabled={busy !== ''}><Play size={12} /> Run</button>
              </span>
            </div>
          ))}
          <div className="sol-actions">
            <button className="btn secondary small" onClick={() => void doRun()} disabled={busy !== ''}><Rocket size={13} /> Run default</button>
            <button className="btn secondary small" onClick={() => void doTest()} disabled={busy !== ''}>{busy === 'test' ? 'Testing…' : 'Run tests'}</button>
            <button className="btn secondary small" onClick={() => void doDebug()} disabled={busy !== ''}>{busy === 'debug' ? 'Checking…' : 'Debug probe'}</button>
          </div>
          {dbg && <p className="muted" style={{ fontSize: 10 }}>Debugger: {dbg.found ? `${dbg.name} — ${dbg.path}` : 'not found (install netcoredbg)'}</p>}

          <h5>Test Explorer</h5>
          {tests.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No test results yet. Run tests to populate.</p> : (
            <div className="test-list">
              {tests.map((t, i) => (
                <div key={i} className={'test-row ' + t.status.toLowerCase()}>
                  <span>{t.status === 'Passed' ? '✓' : t.status === 'Failed' ? '✗' : '○'} {t.name}</span><small>{t.duration}</small>
                </div>
              ))}
            </div>
          )}

          <h5>NuGet packages</h5>
          <div className="form-inline" style={{ marginBottom: 6 }}>
            <input value={pkgId} onChange={(e) => setPkgId(e.target.value)} placeholder="Package id, e.g. Newtonsoft.Json" aria-label="Package id" />
            <input value={pkgVer} onChange={(e) => setPkgVer(e.target.value)} placeholder="Version (optional)" aria-label="Package version" style={{ maxWidth: 110 }} />
          </div>
          <button className="btn secondary small" onClick={() => void doAdd()} disabled={busy !== '' || !pkgId.trim()}><Package size={13} /> Add package</button>
          <div className="pkg-list">
            {(info?.packages || []).map((p) => <div key={p.id} className="pkg-row"><span>{p.id}</span><small>{p.version}</small></div>)}
            {(info?.packages || []).length === 0 && <p className="muted" style={{ fontSize: 10 }}>No PackageReference entries.</p>}
          </div>

          <h5>.NET SDKs & workloads</h5>
          {sdks.map((s) => <div key={s.version} className="tool-row"><span>{s.version}</span><small>{s.path}</small></div>)}
          {workloads.map((w) => <div key={w.slice(0, 20)} className="tool-row"><span>{w.split(/\s+/)[0]}</span><small>workload</small></div>)}
          <p className="muted" style={{ fontSize: 9 }}>WinForms/WPF use the WindowsDesktop SDK (installed). MAUI needs the maui-windows workload (detected above when present). Native designers stay in Visual Studio — this panel builds/runs/tests natively.</p>
          {output && <pre className="sol-output">{output.slice(-4000)}</pre>}
        </>
      )}
    </div>
  );
}
