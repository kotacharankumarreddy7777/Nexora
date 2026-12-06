import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as monaco from 'monaco-editor';
import {
  Bug, Check, ChevronDown, ChevronRight, Code2, Columns2, Command, FileCode, FilePlus,
  FolderOpen, GitBranch, GitCompare, Monitor, MoreHorizontal, Package, Play, Layers, Database, Wrench, Bot, Container, FlaskConical,
  RefreshCw, Rows2, Search, Settings as SettingsIcon, Trash2, X,
} from 'lucide-react';
import { toastText } from '../components/ui';
import type { Notify } from './types';
import { createAgentClient, getAgentToken, getAgentUrl, setAgentToken, AgentError, type TreeNode, type SearchHit, type GitStatus, type ToolInfo, type ProcInfo } from '../ide/agentClient';
import { setupMonaco } from '../ide/monacoSetup';
import { EditorPane, DiffPane, OutlinePanel, DEFAULT_SETTINGS, defineThemes, extractSymbols, langFor, type EditorSettings } from '../ide/EditorPane';
import { FileTree, flattenFiles } from '../ide/FileTree';
import { SolutionExplorer } from '../ide/SolutionExplorer';
import { SqlPanel } from '../ide/SqlPanel';
import { ToolchainPanel } from '../ide/ToolchainPanel';
import { GitPanel } from '../ide/GitPanel';
import { AiPanel } from '../ide/AiPanel';
import { CentrePanel } from '../ide/CentrePanel';
import { DevOpsPanel } from '../ide/DevOpsPanel';
import { SNIPPETS } from '../ide/snippets';

setupMonaco();
try { defineThemes(); } catch { /* monaco may not be ready yet */ }

export type TabState = { path: string; content: string; saved: string; mtimeMs: number; pinned: boolean; conflict?: string };
export type PanelKind = 'Terminal' | 'Problems' | 'Output' | 'Debug Console' | 'Source Control';
export type ActivityKind = 'explorer' | 'search' | 'source' | 'run' | 'extensions' | 'settings' | 'solution' | 'sql' | 'toolchain' | 'ai' | 'centre' | 'devops';

// Rule 7 exception (PROJECT_RULES.md): pre-connection placeholder ONLY. Shown before any folder is opened; never persisted, never presented as real files. Real editing always goes through the agent.
// No placeholder files: the explorer stays empty until a real folder is opened via the agent.
const DEMO_FILES: Record<string, string> = {};
const RECENT_KEY = 'md1106-recent-projects';
const SETTINGS_KEY = 'md1106-editor-settings';

export function loadEditorSettings(): EditorSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<EditorSettings>) };
  } catch { /* ignore */ }
  return DEFAULT_SETTINGS;
}

export function saveEditorSettings(s: EditorSettings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
export function CodeWorkspace({ notify }: { notify: Notify }) {
  const [client, setClient] = useState(() => createAgentClient(getAgentUrl(), getAgentToken()));
  const [agentUrlState, setAgentUrlState] = useState(getAgentUrl());
  const [pairCode, setPairCode] = useState('');
  const [token, setToken] = useState(getAgentToken());
  const [connected, setConnected] = useState(false);
  const [showConnect, setShowConnect] = useState(false);
  const connectRef = useRef<HTMLDivElement | null>(null);
  const [folderInput, setFolderInput] = useState('');
  const [roots, setRoots] = useState<string[]>([]);
  const [activeRoot, setActiveRoot] = useState('');
  const [recent, setRecent] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') as string[]; } catch { return []; } });
  const [tree, setTree] = useState<TreeNode[] | null>(null);
  const [tabs, setTabs] = useState<TabState[]>([]);
  const [activePath, setActivePath] = useState('');
  const [splitPath, setSplitPath] = useState('');
  const [splitOpen, setSplitOpen] = useState(false);
  const [activity, setActivity] = useState<ActivityKind>('explorer');
  const [panel, setPanel] = useState<PanelKind>('Terminal');
  const [settings, setSettings] = useState<EditorSettings>(loadEditorSettings);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [terminalInput, setTerminalInput] = useState('');
  const [output, setOutput] = useState('NEXORA integrated terminal.\nAll output below comes from real processes via the Windows Local Agent (allow-listed commands). Pair the agent and open a folder to edit real files. Terminal output below comes from real processes on this PC via the agent â€” nothing is simulated.');
  const [watchLog, setWatchLog] = useState<string[]>([]);
  const [problems, setProblems] = useState<{ path: string; line: number; message: string; severity: string }[]>([]);
  const [gitInfo, setGitInfo] = useState<GitStatus | null>(null);
  const [gitLog, setGitLog] = useState<{ hash: string; message: string }[]>([]);
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [procs, setProcs] = useState<ProcInfo[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [replaceQ, setReplaceQ] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [diffPath, setDiffPath] = useState('');
  const [diffOriginal, setDiffOriginal] = useState('');
  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1 });
  const [busy, setBusy] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const splitEditorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const pollRef = useRef<number | undefined>(undefined);

  const rebuildClient = useCallback((url: string, tok: string) => {
    const c = createAgentClient(url, tok);
    setClient(c);
    return c;
  }, []);

  useEffect(() => { rebuildClient(agentUrlState, token); }, [agentUrlState, token, rebuildClient]);
  useEffect(() => { saveEditorSettings(settings); }, [settings]);

  const activeTab = tabs.find((t) => t.path === activePath);
  const splitTab = tabs.find((t) => t.path === splitPath);
  const isDirty = (t?: TabState) => !!t && t.content !== t.saved;
  const appendOutput = (s: string) => setOutput((o) => (o ? o + '\n' + s : s));

  const refreshProblems = useCallback(() => {
    const ed = editorRef.current;
    const model = ed?.getModel();
    if (!model) { setProblems([]); return; }
    const markers = monaco.editor.getModelMarkers({ resource: model.uri });
    setProblems(markers.map((m) => ({
      path: activePath, line: m.startLineNumber,
      message: m.message, severity: m.severity === monaco.MarkerSeverity.Error ? 'Error' : 'Warning',
    })));
  }, [activePath]);

  const openFilePath = useCallback(async (path: string, c?: ReturnType<typeof createAgentClient>) => {
    const api = c || client;
    setTabs((ts) => (ts.some((t) => t.path === path) ? ts : [...ts, { path, content: '', saved: '', mtimeMs: 0, pinned: false }]));
    setActivePath(path);
    try {
      const [text, meta] = await Promise.all([api.readFile(path), api.fileMeta(path).catch(() => ({ size: 0, mtimeMs: 0 }))]);
      setTabs((ts) => ts.map((t) => (t.path === path ? { ...t, content: text, saved: text, mtimeMs: meta.mtimeMs } : t)));
    } catch (e) {
      notify(toastText(e));
      setTabs((ts) => ts.map((t) => (t.path === path ? { ...t, content: `// Could not open ${path}\n// ${toastText(e)}\n` } : t)));
    }
  }, [client, notify]);

  const loadTree = useCallback(async (c?: ReturnType<typeof createAgentClient>) => {
    const api = c || client;
    try {
      const data = await api.tree();
      setTree(data);
      return data;
    } catch (e) { notify(toastText(e)); return null; }
  }, [client, notify]);

  const rememberRecent = useCallback((folder: string) => {
    setRecent((prev) => {
      const next = [folder, ...prev.filter((p) => p !== folder)].slice(0, 6);
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const testConnection = useCallback(async () => {
    setBusy('connect');
    try {
      const c = createAgentClient(agentUrlState, token);
      const h = await c.health();
      setConnected(true);
      appendOutput(`[agent] ${h.agent} v${h.version} reachable (${h.pairedDevices} paired devices)`);
      notify('Local agent reachable.');
      return c;
    } catch {
      setConnected(false);
      notify('Agent not reachable. Start it: cd local-agent then npm run dev');
      return null;
    } finally { setBusy(''); }
  }, [agentUrlState, token, notify]);

  const pair = async () => {
    setBusy('pair');
    try {
      const c = createAgentClient(agentUrlState, '');
      const data = await c.pair(pairCode, 'NEXORA PWA IDE');
      setToken(data.token);
      setAgentToken(data.token);
      setDeviceId(data.deviceId);
      rebuildClient(agentUrlState, data.token);
      notify('Device paired.');
      appendOutput(`[agent] Paired device ${data.deviceId.slice(0, 8)}...`);
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  };

  const openFolder = useCallback(async (folder: string, c?: ReturnType<typeof createAgentClient>) => {
    const api = c || client;
    setBusy('folder');
    try {
      const r = await api.selectFolder(folder);
      const root = r.root;
      setRoots((prev) => Array.from(new Set([root, ...prev])));
      setActiveRoot(root);
      rememberRecent(root);
      appendOutput(`[folder] ${root}`);
      await loadTree(api);
      await api.watchStart().catch(() => {});
      try { setGitInfo(await api.gitStatus()); } catch { setGitInfo(null); }
      try { setGitLog(await api.gitLog(5)); } catch { setGitLog([]); }
    } catch (e) { notify(toastText(e)); } finally { setBusy(''); }
  }, [client, loadTree, notify, rememberRecent]);

  const saveTab = useCallback(async (path: string) => {
    const tab = tabs.find((t) => t.path === path);
    if (!tab) return;
    if (!activeRoot) { notify('Connect the agent and open a folder first - demo placeholder files are read-only and never written to disk.'); return; }
    if (settings.formatOnSave) { try { await editorRef.current?.getAction('editor.action.formatDocument')?.run(); } catch { /* ignore */ } }
    try {
      const r = await client.writeFileSafe(path, tab.content, tab.mtimeMs);
      setTabs((ts) => ts.map((t) => (t.path === path ? { ...t, saved: t.content, mtimeMs: r.meta.mtimeMs, conflict: undefined } : t)));
      notify(`Saved ${path}`);
    } catch (e) {
      if (e instanceof AgentError && e.status === 409) {
        let disk = '';
        try { disk = await client.readFile(path); } catch { /* ignore */ }
        setTabs((ts) => ts.map((t) => (t.path === path ? { ...t, conflict: disk } : t)));
        setDiffPath(path); setDiffOriginal(disk);
        setPanel('Output');
        notify('Conflict: file changed on disk. Compare and resolve.');
      } else {
        notify(toastText(e));
      }
    }
  }, [client, tabs, activeRoot, notify, settings.formatOnSave]);

  const resolveConflict = async (mode: 'mine' | 'theirs') => {
    const tab = tabs.find((t) => t.path === diffPath);
    if (!tab) return;
    try {
      if (mode === 'mine') {
        const meta = await client.fileMeta(diffPath).catch(() => ({ size: 0, mtimeMs: 0 }));
        const r = await client.writeFileSafe(diffPath, tab.content, meta.mtimeMs);
        setTabs((ts) => ts.map((t) => (t.path === diffPath ? { ...t, saved: t.content, mtimeMs: r.meta.mtimeMs, conflict: undefined } : t)));
        notify('Your version saved.');
      } else {
        const meta = await client.fileMeta(diffPath).catch(() => ({ size: 0, mtimeMs: 0 }));
        setTabs((ts) => ts.map((t) => (t.path === diffPath ? { ...t, content: tab.conflict || '', saved: tab.conflict || '', mtimeMs: meta.mtimeMs, conflict: undefined } : t)));
        notify('Disk version loaded.');
      }
      setDiffPath('');
    } catch (e) { notify(toastText(e)); }
  };

  const closeTab = (path: string) => {
    const tab = tabs.find((t) => t.path === path);
    if (tab?.pinned) { notify('Unpin the tab first to close it.'); return; }
    if (tab && isDirty(tab) && !window.confirm(`${path} has unsaved changes. Close anyway?`)) return;
    setTabs((ts) => ts.filter((t) => t.path !== path));
    if (activePath === path) {
      const rest = tabs.filter((t) => t.path !== path);
      setActivePath(rest[0]?.path || '');
    }
    if (splitPath === path) { setSplitPath(''); setSplitOpen(false); }
  };

  const togglePin = (path: string) => setTabs((ts) => ts.map((t) => (t.path === path ? { ...t, pinned: !t.pinned } : t)));
  const openInSplit = (path: string) => { setSplitPath(path); setSplitOpen(true); };

  const createEntry = async (kind: 'file' | 'directory') => {
    const n = window.prompt(kind === 'file' ? 'New file path (e.g. src/new.ts):' : 'New folder path (e.g. src/components):');
    if (!n || !n.trim()) return;
    if (!activeRoot) { notify('Open a folder first.'); return; }
    try {
      await client.createFile(n.trim(), kind);
      await loadTree();
      notify(kind === 'file' ? 'File created.' : 'Folder created.');
      if (kind === 'file') void openFilePath(n.trim());
    } catch (e) { notify(toastText(e)); }
  };

  const renameEntry = async (path: string) => {
    const to = window.prompt('Rename / move to:', path);
    if (!to || to.trim() === path) return;
    try {
      await client.rename(path, to.trim());
      await loadTree();
      setTabs((ts) => ts.map((t) => (t.path === path ? { ...t, path: to.trim() } : t)));
      if (activePath === path) setActivePath(to.trim());
      notify('Renamed.');
    } catch (e) { notify(toastText(e)); }
  };

  const deleteEntry = async (path: string) => {
    if (!window.confirm(`Delete ${path} from disk? This cannot be undone.`)) return;
    try {
      await client.deleteFile(path);
      setTabs((ts) => ts.filter((t) => t.path !== path));
      await loadTree();
      notify('Deleted.');
    } catch (e) { notify(toastText(e)); }
  };

  const moveEntry = async (from: string, toDir: string) => {
    const base = (from.split('/').pop() || from);
    const target = toDir ? `${toDir}/${base}` : base;
    if (target === from) return;
    try {
      await client.move(from, target);
      await loadTree();
      notify(`Moved to ${target}`);
    } catch (e) { notify(toastText(e)); }
  };

  const runSearch = async () => {
    if (!searchQ.trim() || !activeRoot) return;
    try {
      const r = await client.search(searchQ.trim());
      setHits(r);
      setPanel('Output');
      appendOutput(`[search] ${r.length} hit(s) for "${searchQ.trim()}"`);
    } catch (e) { notify(toastText(e)); }
  };

  const runReplace = async () => {
    if (!searchQ.trim() || !activeRoot) return;
    if (!window.confirm(`Replace all "${searchQ}" with "${replaceQ}" across the project?`)) return;
    try {
      const r = await client.searchReplace(searchQ, replaceQ);
      notify(`Replaced ${r.replacements} occurrence(s) in ${r.files.length} file(s).`);
      appendOutput(`[replace] ${r.replacements} in ${r.files.join(', ')}`);
      await runSearch();
    } catch (e) { notify(toastText(e)); }
  };

  const runCommand = async (raw: string) => {
    const parts = raw.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return;
    const [command, ...args] = parts;
    appendOutput(`PS NEXORA> ${raw}`);
    try {
      const r = await client.command(command, args);
      const text = `${r.stdout || ''}${r.stderr || ''}`.trim();
      appendOutput(text + (r.ok ? '' : `\n[exit ${r.code ?? 'error'}]`));
    } catch (e) { appendOutput(toastText(e)); }
  };

  const formatActive = useCallback(async () => {
    const ed = editorRef.current;
    if (!ed) return;
    try { await ed.getAction('editor.action.formatDocument')?.run(); notify('Formatted.'); }
    catch { notify('No formatter available for this file type.'); }
  }, [notify]);

  const openDiff = async (path: string) => {
    try {
      const orig = await client.gitShow(`HEAD:${path}`).catch(() => '');
      setDiffPath(path); setDiffOriginal(orig);
      setPanel('Output');
    } catch (e) { notify(toastText(e)); }
  };

  const refreshGit = useCallback(async () => {
    if (!activeRoot) return;
    try { setGitInfo(await client.gitStatus()); } catch { setGitInfo(null); }
    try { setGitLog(await client.gitLog(8)); } catch { setGitLog([]); }
  }, [client, activeRoot]);

  const loadTools = useCallback(async () => {
    try { setTools(await client.tools()); } catch { setTools([]); }
  }, [client]);

  const loadProcs = useCallback(async () => {
    try { const l = await client.processes(); setProcs(Array.isArray(l) ? l : []); } catch { setProcs([]); }
  }, [client]);

  const startDev = async () => {
    try {
      const r = await client.devServer('dev');
      notify('Dev server started.');
      appendOutput(`[devserver] ${r.process.id.slice(-6)} npm run dev`);
      setPanel('Output');
      await loadProcs();
    } catch (e) { notify(toastText(e)); }
  };

  const stopProc = async (id: string) => {
    try { await client.stopProcess(id); await loadProcs(); } catch (e) { notify(toastText(e)); }
  };

  const insertSnippet = useCallback((text: string) => {
    const ed = editorRef.current;
    if (!ed) return;
    const sel = ed.getSelection();
    const pos = sel ? sel.getStartPosition() : ed.getPosition();
    if (!pos) return;
    ed.executeEdits('snippet', [{ range: new monaco.Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column), text, forceMoveMarkers: true }]);
    ed.focus();
  }, []);

  const commands = useMemo(() => {
    const list: { label: string; hint: string; run: () => void }[] = [
      { label: 'Save File', hint: 'Ctrl+S', run: () => { if (activePath) void saveTab(activePath as string); } },
      { label: 'Format Document', hint: 'Shift+Alt+F', run: () => void formatActive() },
      { label: 'Go to Line...', hint: 'Ctrl+G', run: () => { editorRef.current?.getAction('editor.action.gotoLine')?.run(); } },
      { label: 'Find in File', hint: 'Ctrl+F', run: () => { editorRef.current?.getAction('actions.find')?.run(); } },
      { label: 'Replace in File', hint: 'Ctrl+H', run: () => { editorRef.current?.getAction('editor.action.startFindReplaceAction')?.run(); } },
      { label: 'Toggle Minimap', hint: '', run: () => setSettings((s) => ({ ...s, minimap: !s.minimap })) },
      { label: 'Split Editor Right', hint: '', run: () => { if (activePath) openInSplit(activePath); } },
      { label: 'Close Split Editor', hint: '', run: () => setSplitOpen(false) },
      { label: 'Show Problems', hint: '', run: () => setPanel('Problems') },
      { label: 'Show Source Control', hint: '', run: () => { setActivity('source'); setPanel('Source Control'); } },
      { label: 'Refresh File Tree', hint: '', run: () => void loadTree() },
      { label: 'Start Dev Server', hint: '', run: () => void startDev() },
      { label: 'Detect Installed Tools', hint: '', run: () => void loadTools() },
      { label: 'Insert Console Log', hint: '', run: () => insertSnippet('console.log();') },
      { label: 'Find All References', hint: 'Shift+F12', run: () => { editorRef.current?.getAction('editor.action.referenceSearch.trigger')?.run(); } },
      { label: 'Go to Definition', hint: 'F12', run: () => { editorRef.current?.getAction('editor.action.revealDefinition')?.run(); } },
      { label: 'Rename Symbol', hint: 'F2', run: () => { editorRef.current?.getAction('editor.action.rename')?.run(); } },
      ...SNIPPETS.map((s) => ({ label: `Snippet: ${s.prefix} - ${s.description}`, hint: s.prefix, run: () => insertSnippet(s.body.join('\n')) })),
    ];
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePath, settings.minimap, saveTab, formatActive, loadTree, insertSnippet]);

  const filteredCommands = commands.filter((c) => c.label.toLowerCase().includes(paletteQuery.toLowerCase()));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'p') { e.preventDefault(); setPaletteOpen(true); setPaletteQuery(''); setPaletteIndex(0); }
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); if (activePath) void saveTab(activePath as string); }
      if (e.key === 'Escape') setPaletteOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activePath, saveTab]);

  const onEditorMount = (editor: monaco.editor.IStandaloneCodeEditor) => {
    editorRef.current = editor;
    editor.onDidChangeCursorPosition((e) => setCursorInfo({ line: e.position.lineNumber, col: e.position.column }));
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => { if (activePath) void saveTab(activePath as string); });
    editor.addCommand(monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF, () => { void formatActive(); });
    editor.onDidChangeModelContent(() => refreshProblems());
  };

  useEffect(() => {
    if (!connected || !activeRoot) return;
    const tick = async () => {
      try {
        const events = await client.watchEvents();
        if (events.length) {
          const lines = events.map((e) => `${e.change}: ${e.path}`);
          setWatchLog((p) => [...lines, ...p].slice(0, 24));
          for (const ev of events) {
            if (ev.change === 'deleted') {
              setTabs((ts) => ts.filter((t) => t.path !== ev.path));
            } else {
              const tab = tabs.find((t) => t.path === ev.path);
              if (tab && !isDirty(tab)) {
                try {
                  const [text, meta] = await Promise.all([client.readFile(ev.path), client.fileMeta(ev.path).catch(() => ({ size: 0, mtimeMs: 0 }))]);
                  setTabs((ts) => ts.map((t) => (t.path === ev.path ? { ...t, content: text, saved: text, mtimeMs: meta.mtimeMs } : t)));
                } catch { /* ignore */ }
              } else if (tab && isDirty(tab)) {
                try { const disk = await client.readFile(ev.path); setTabs((ts) => ts.map((t) => (t.path === ev.path ? { ...t, conflict: disk } : t))); } catch { /* ignore */ }
              }
            }
          }
          await loadTree();
        }
      } catch { /* keep polling */ }
      void loadProcs();
    };
    void tick();
    pollRef.current = window.setInterval(() => { void tick(); }, 2500);
    return () => window.clearInterval(pollRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, connected, activeRoot]);

  const fileList = useMemo(() => (tree ? flattenFiles(tree) : Object.keys(DEMO_FILES)), [tree]);
  const conflictTab = tabs.find((t) => t.conflict);
const settingsPanel = (
    <div className="ide-settings">
      <h4>Editor settings</h4>
      <label>Font size <input type="number" min={10} max={22} value={settings.fontSize} onChange={(e) => setSettings((s) => ({ ...s, fontSize: Number(e.target.value) || 13 }))} /></label>
      <label>Font family <input value={settings.fontFamily} onChange={(e) => setSettings((s) => ({ ...s, fontFamily: e.target.value }))} /></label>
      <label>Theme
        <select value={settings.theme} onChange={(e) => setSettings((s) => ({ ...s, theme: e.target.value }))}>
          <option value="md1106-light">NEXORA Light (Stitch)</option>
          <option value="md1106-soft">NEXORA Soft</option>
          <option value="md1106-contrast">NEXORA Contrast</option>
          <option value="vs">VS Light</option>
        </select>
      </label>
      <label>Tab size <input type="number" min={1} max={8} value={settings.tabSize} onChange={(e) => setSettings((s) => ({ ...s, tabSize: Number(e.target.value) || 2 }))} /></label>
      <label>Word wrap
        <select value={settings.wordWrap} onChange={(e) => setSettings((s) => ({ ...s, wordWrap: e.target.value as 'on' | 'off' }))}>
          <option value="on">On</option><option value="off">Off</option>
        </select>
      </label>
      <label>Multi-cursor modifier
        <select value={settings.multiCursorModifier} onChange={(e) => setSettings((s) => ({ ...s, multiCursorModifier: e.target.value as 'alt' | 'ctrlCmd' }))}>
          <option value="alt">Alt</option><option value="ctrlCmd">Ctrl/Cmd</option>
        </select>
      </label>
      <label className="check-row"><input type="checkbox" checked={settings.minimap} onChange={(e) => setSettings((s) => ({ ...s, minimap: e.target.checked }))} /> Minimap</label>
      <label className="check-row"><input type="checkbox" checked={settings.folding} onChange={(e) => setSettings((s) => ({ ...s, folding: e.target.checked }))} /> Code folding</label>
      <label className="check-row"><input type="checkbox" checked={settings.breadcrumbs} onChange={(e) => setSettings((s) => ({ ...s, breadcrumbs: e.target.checked }))} /> Breadcrumbs</label>
      <label className="check-row"><input type="checkbox" checked={settings.smoothScrolling} onChange={(e) => setSettings((s) => ({ ...s, smoothScrolling: e.target.checked }))} /> Smooth scrolling</label>
      <label className="check-row"><input type="checkbox" checked={settings.formatOnSave} onChange={(e) => setSettings((s) => ({ ...s, formatOnSave: e.target.checked }))} /> Format on save</label>
      <p className="muted" style={{ fontSize: 10 }}>Shortcuts: Ctrl+P palette, Ctrl+S save, Ctrl+F find, Ctrl+H replace, Ctrl+G go to line, Shift+Alt+F format, F12 definition, F2 rename, Shift+F12 references, Alt+click multiple cursors.</p>
    </div>
  );

  const sidePanel = () => {
    if (activity === 'search') {
      return (
        <div className="ide-side-body">
          <div className="ide-side-title">SEARCH</div>
          <div className="form-inline" style={{ marginBottom: 8 }}>
            <input value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Search in files..." aria-label="Search in files" onKeyDown={(e) => { if (e.key === 'Enter') void runSearch(); }} />
            <button className="btn primary small" onClick={() => void runSearch()} disabled={!activeRoot}>Find</button>
          </div>
          <div className="form-inline" style={{ marginBottom: 8 }}>
            <input value={replaceQ} onChange={(e) => setReplaceQ(e.target.value)} placeholder="Replace with..." aria-label="Replace with" />
            <button className="btn secondary small" onClick={() => void runReplace()} disabled={!activeRoot || !searchQ.trim()}>Replace all</button>
          </div>
          {hits.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No results. Run a search to see matches.</p> : (
            <div className="search-hits">
              {hits.slice(0, 60).map((h, i) => (
                <button key={i} className="search-hit" onClick={() => void openFilePath(h.path)}>
                  <b>{h.path}:{h.line}</b><span>{h.text}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }
    if (activity === 'source') {
      return <GitPanel client={client} notify={notify} onOpenDiff={(path) => void openDiff(path)} />;
    }
        if (activity === 'run') {
      return (
        <div className="ide-side-body">
          <div className="ide-side-title">RUN AND DEBUG</div>
          <p className="muted" style={{ fontSize: 10 }}>Launch configurations run through the agent process manager.</p>
          <div className="run-actions">
            <button className="btn primary small" onClick={() => void startDev()} disabled={!activeRoot}><Play size={13} /> Run dev server</button>
            <button className="btn secondary small" onClick={() => void loadProcs()}><RefreshCw size={13} /> Refresh processes</button>
          </div>
          {procs.length === 0 ? <p className="muted" style={{ fontSize: 10 }}>No managed processes.</p> : procs.map((p) => (
            <div key={p.id} className="proc-row">
              <span>{p.command} {p.args.join(' ')} [{p.status}]</span>
              {p.status === 'running' && <button className="btn danger small" onClick={() => void stopProc(p.id)}>Stop</button>}
            </div>
          ))}
          <h5>Installed tools</h5>
          {tools.length === 0 ? <button className="btn secondary small" onClick={() => void loadTools()}>Detect tools</button> : tools.map((t) => (
            <div key={t.command + t.name} className="tool-row"><span>{t.found ? 'OK' : '--'} {t.name}</span><small>{t.found ? t.version : 'not found'}</small></div>
          ))}
          <p className="muted" style={{ fontSize: 10 }}>Full DAP debugging arrives in a later phase; process output appears in Terminal.</p>
        </div>
      );
    }
    if (activity === 'extensions') {
      return (
        <div className="ide-side-body">
          <div className="ide-side-title">EXTENSIONS</div>
          <p className="muted" style={{ fontSize: 10 }}>Built-in Monaco language features are active (TypeScript/JS IntelliSense, JSON, CSS, HTML workers).</p>
          {['TypeScript & JavaScript (built-in)', 'JSON Language Features', 'HTML/CSS Language Features', 'Markdown (basic)'].map((x) => (
            <div key={x} className="ext-row"><span>{x}</span><span className="status done">Enabled</span></div>
          ))}
          <p className="muted" style={{ fontSize: 10 }}>Third-party VS Code extensions need the Open VSX host - planned later.</p>
        </div>
      );
    }
    if (activity === 'solution') {
      const bridge = {
        solution: () => client.solution(),
        projectInfo: (path?: string) => client.projectInfo(path),
        sdks: () => client.sdks(),
        launchProfiles: () => client.launchProfiles(),
        packages: (path?: string) => client.packages(path),
        build: (action: 'build' | 'rebuild' | 'clean' | 'restore', target?: string, project?: string) => client.dotnetBuild(action, target, project),
        test: (target?: string) => client.dotnetTest(target),
        run: (profile?: string, project?: string) => client.dotnetRun(profile, project),
        addPackage: (id: string, version?: string, project?: string) => client.addPackage(id, version, project),
        debugProbe: () => client.debugProbe(),
      };
      return <SolutionExplorer bridge={bridge} notify={notify} onOpenFile={(path) => void openFilePath(path)} />;
    }
    if (activity === 'devops') {
      return <DevOpsPanel client={client} notify={notify} />;
    }
    if (activity === 'centre') {
      return <CentrePanel client={client} notify={notify} />;
    }
    if (activity === 'ai') {
      return (
        <AiPanel client={client} notify={notify} activePath={activePath}
          getSelection={() => { const ed = editorRef.current; const sel = ed?.getSelection(); return sel && !sel.isEmpty() ? (ed?.getModel()?.getValueInRange(sel) || '') : ''; }}
          getTerminalText={() => output} />
      );
    }
    if (activity === 'toolchain') {
      const langBridge = {
        toolchain: () => client.toolchain(),
        pythonEnv: () => client.pythonEnv(),
        createVenv: () => client.createVenv(),
        langFormat: (file: string, language: string) => client.langFormat(file, language),
        langLint: (file?: string) => client.langLint(file),
        langTest: (language: string) => client.langTest(language),
      };
      return <ToolchainPanel bridge={langBridge} notify={notify} activePath={activePath} />;
    }
    if (activity === 'sql') {
      return <SqlPanel notify={notify} />;
    }    if (activity === 'settings') return settingsPanel;
    return (
      <div className="ide-side-body">
        <div className="ide-side-title">EXPLORER <MoreHorizontal size={15} /></div>
        {roots.length > 1 && (
          <div className="root-switcher">
            {roots.map((r) => <button key={r} className={'chip ' + (r === activeRoot ? 'active' : '')} onClick={() => void openFolder(r)}>{r.split(/[\\/]/).pop() || r}</button>)}
          </div>
        )}
        {recent.length > 0 && !activeRoot && (
          <>
            <p className="muted" style={{ fontSize: 10 }}>Recent projects:</p>
            {recent.map((r) => <button key={r} className="file-item" onClick={() => void openFolder(r)}><FolderOpen size={13} /> {r}</button>)}
          </>
        )}
        {tree ? (
          <FileTree tree={tree} active={activePath} onOpen={(p) => void openFilePath(p)} onDropTo={(dir, src) => void moveEntry(src, dir)} />
        ) : (
          <>
            <div className="tree-root"><ChevronDown size={13} /> No folder open â€” connect the agent and open a real project folder</div>
            {Object.keys(DEMO_FILES).map((f) => (
              <button key={f} className={'file-item ' + (activePath === f ? 'selected' : '')} onClick={() => void openFilePath(f)}>
                <FileCode size={14} />{f}
              </button>
            ))}
          </>
        )}
        <div className="explorer-actions">
          <button className="btn secondary small" onClick={() => void createEntry('file')}><FilePlus size={13} /> File</button>
          <button className="btn secondary small" onClick={() => void createEntry('directory')}><FolderOpen size={13} /> Folder</button>
          {activePath && activeRoot && (
            <>
              <button className="btn secondary small" onClick={() => void renameEntry(activePath)}>Rename</button>
              <button className="btn danger small" onClick={() => void deleteEntry(activePath)}><Trash2 size={13} /></button>
            </>
          )}
        </div>
        <p className="muted" style={{ fontSize: 9, marginTop: 8 }}>Tip: drag files onto folders to move them. External edits reload automatically.</p>
      </div>
    );
  };

  const panelContent = () => {
    if (panel === 'Problems') {
      return problems.length === 0
        ? 'No problems detected.\nOpen a TypeScript file - diagnostics from the built-in TS server appear here.'
        : problems.map((p) => `${p.severity} ${p.path}:${p.line} - ${p.message}`).join('\n');
    }
    if (panel === 'Source Control') {
      if (!gitInfo?.isRepo) return activeRoot ? 'Not a Git repository.\nTerminal: git init' : 'Open a folder to see source control.';
      return `Branch: ${gitInfo.branch}\nDirty: ${gitInfo.dirty ? 'yes' : 'no'}\n${(gitInfo.changes || []).map((c) => `${c.status} ${c.path}`).join('\n')}`;
    }
    if (panel === 'Debug Console') return 'Debug adapters (DAP) are not wired yet.\nUse Run and Debug to start/stop managed processes; output lands in Terminal.';
    if (panel === 'Output') {
      const watch = watchLog.length ? `\n\nFile events:\n${watchLog.join('\n')}` : '';
      const toolLines = tools.length ? `\n\nTools:\n${tools.map((t) => `${t.found ? 'OK' : '--'} ${t.name} - ${t.found ? t.version : 'not found'}`).join('\n')}` : '';
      return `${output}${watch}${toolLines}`;
    }
    return output;
  };
return (
    <div className="ide-shell">
      <div className="ide-toolbar">
        <div className="ide-title"><Code2 size={17} /> <b>Code Workspace</b><span className="ide-project">{activeRoot ? activeRoot.split(/[\\/]/).pop() : 'NEXORA'}</span></div>
        <div className="ide-tools">
          <button className="btn secondary small" onClick={() => { setPaletteOpen(true); setPaletteQuery(''); setPaletteIndex(0); }}><Command size={14} /> Command Palette</button>
          <button className="btn secondary small" onClick={() => { const next = !showConnect; setShowConnect(next); if (next) { window.setTimeout(() => connectRef.current?.scrollIntoView({ block: "nearest" }), 50); } }}><Monitor size={14} /> {connected ? 'Agent connected' : 'Connect local agent'}</button>
          <button className="btn primary small" onClick={() => activePath && void saveTab(activePath as string)} disabled={!activePath}><Check size={14} /> Save</button>
        </div>
      </div>

      {showConnect && (
        <div className="connect-box" ref={connectRef}>
          <b>Windows Local Development Agent</b>
          <div className="form-inline">
            <input value={agentUrlState} onChange={(e) => setAgentUrlState(e.target.value)} placeholder="Agent URL" aria-label="Agent URL" />
            <input value={pairCode} onChange={(e) => setPairCode(e.target.value)} placeholder="Pairing code (from local-agent/.env)" aria-label="Pairing code" />
            <button className="btn secondary" onClick={() => void testConnection()} disabled={busy === 'connect'}>Test connection</button>
            <button className="btn primary" onClick={() => void pair()} disabled={busy === 'pair' || !pairCode.trim()}>Pair device</button>
          </div>
          <div className="form-inline">
            <input value={folderInput} onChange={(e) => setFolderInput(e.target.value)} placeholder={'Project folder path, e.g. C:\\Users\\You\\Desktop\\my-project'} aria-label="Project folder path" />
            <button className="btn primary" onClick={() => void openFolder(folderInput.trim())} disabled={busy === 'folder' || !token}>Open folder</button>
            <button className="btn secondary" onClick={() => void loadTree()} disabled={!token}>Refresh tree</button>
          </div>
          <small>{connected ? (activeRoot ? `Folder: ${activeRoot}` : 'Agent reachable - open a folder to edit real files.') : 'Start the agent (local-agent then npm run dev), then pair.'} {deviceId ? ` Device ${deviceId.slice(0, 8)}...` : ''}</small>
        </div>
      )}

      {paletteOpen && (
        <div className="palette-shade" onClick={() => setPaletteOpen(false)}>
          <div className="palette-box" onClick={(e) => e.stopPropagation()}>
            <input autoFocus value={paletteQuery} onChange={(e) => { setPaletteQuery(e.target.value); setPaletteIndex(0); }}
              placeholder="Type a command or file... (Ctrl+P)"
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setPaletteIndex((i) => Math.min(i + 1, filteredCommands.length - 1)); }
                if (e.key === 'ArrowUp') { e.preventDefault(); setPaletteIndex((i) => Math.max(i - 1, 0)); }
                if (e.key === 'Enter') { const c = filteredCommands[paletteIndex]; if (c) { c.run(); setPaletteOpen(false); } }
              }} />
            <div className="palette-list">
              {filteredCommands.slice(0, 24).map((c, i) => (
                <button key={c.label} className={'palette-item ' + (i === paletteIndex ? 'active' : '')} onMouseEnter={() => setPaletteIndex(i)} onClick={() => { c.run(); setPaletteOpen(false); }}>
                  <span>{c.label}</span>{c.hint && <kbd>{c.hint}</kbd>}
                </button>
              ))}
              {filteredCommands.length === 0 && <p className="muted" style={{ padding: 10, fontSize: 11 }}>No matching commands.</p>}
              {paletteQuery.trim() && fileList.filter((f) => f.toLowerCase().includes(paletteQuery.toLowerCase())).slice(0, 8).map((f) => (
                <button key={f} className="palette-item" onClick={() => { void openFilePath(f); setPaletteOpen(false); }}>
                  <span>Open file: {f}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {conflictTab && !diffPath && (
        <div className="conflict-banner" role="alert">
          <span><b>Conflict in {conflictTab.path}:</b> the file changed on disk. Compare below, then keep yours or load disk.</span>
          <button className="btn secondary small" onClick={() => { setDiffPath(conflictTab.path); setDiffOriginal(conflictTab.conflict || ''); }}>Compare</button>
          <button className="btn secondary small" onClick={() => void resolveConflict('theirs')}>Load disk version</button>
          <button className="btn primary small" onClick={() => void resolveConflict('mine')}>Keep mine and save</button>
        </div>
      )}

      <div className="ide-main">
        <aside className="ide-activity">
          <button title="Explorer (Ctrl+Shift+E)" aria-label="Explorer" className={activity === 'explorer' ? 'active' : ''} onClick={() => setActivity('explorer')}><FolderOpen size={18} /></button>
          <button title="Search (Ctrl+Shift+F)" aria-label="Search" className={activity === 'search' ? 'active' : ''} onClick={() => setActivity('search')}><Search size={18} /></button>
          <button title="Source Control" aria-label="Source control" className={activity === 'source' ? 'active' : ''} onClick={() => { setActivity('source'); setPanel('Source Control'); }}><GitBranch size={18} /></button>
          <button title="Run and Debug" aria-label="Run and debug" className={activity === 'run' ? 'active' : ''} onClick={() => setActivity('run')}><Play size={18} /></button>
          <button title="Solution Explorer (.NET)" aria-label="Solution Explorer" className={activity === 'solution' ? 'active' : ''} onClick={() => setActivity('solution')}><Layers size={18} /></button>
          <button title="SQL Server" aria-label="SQL Server" className={activity === 'sql' ? 'active' : ''} onClick={() => setActivity('sql')}><Database size={18} /></button>
          <button title="Toolchain Manager" aria-label="Toolchain Manager" className={activity === 'toolchain' ? 'active' : ''} onClick={() => setActivity('toolchain')}><Wrench size={18} /></button>
          <button title="AI Assistant" aria-label="AI Assistant" className={activity === 'ai' ? 'active' : ''} onClick={() => setActivity('ai')}><Bot size={18} /></button>
          <button title="Database, API and Docker Centre" aria-label="Management Centre" className={activity === 'centre' ? 'active' : ''} onClick={() => setActivity('centre')}><Container size={18} /></button>
          <button title="Testing and DevOps Centre" aria-label="Testing and DevOps" className={activity === 'devops' ? 'active' : ''} onClick={() => setActivity('devops')}><FlaskConical size={18} /></button>
          <button title="Extensions" aria-label="Extensions" className={activity === 'extensions' ? 'active' : ''} onClick={() => setActivity('extensions')}><Package size={18} /></button>
          <span className="ide-activity-spacer" />
          <button title="Settings" aria-label="Settings" className={activity === 'settings' ? 'active' : ''} onClick={() => setActivity('settings')}><SettingsIcon size={18} /></button>
        </aside>
        <aside className="ide-explorer wide">{sidePanel()}</aside>

        <section className="editor-zone">
          <div className="editor-tabs">
            {tabs.map((t) => (
              <span key={t.path} className={'editor-tab-wrap ' + (activePath === t.path ? 'current' : '')}>
                <button className="editor-tab-main" onClick={() => setActivePath(t.path)} title={t.path}>
                  <FileCode size={13} />{t.path.split('/').pop()}
                  {isDirty(t) ? <span className="dirty-dot" /> : null}
                  {t.pinned && <span className="pin-ico">P</span>}
                  {t.conflict ? <span className="status high">!</span> : null}
                </button>
                <button className="tab-pin-btn" title={t.pinned ? 'Unpin tab' : 'Pin tab'} aria-label="Pin tab" onClick={() => togglePin(t.path)}>{t.pinned ? 'U' : 'P'}</button>
                <button className="tab-close-btn" title="Close tab" aria-label="Close tab" onClick={() => closeTab(t.path)}><X size={12} /></button>
                <button className="tab-split-btn" title="Open in split editor" aria-label="Split editor" onClick={() => openInSplit(t.path)}><Columns2 size={11} /></button>
              </span>
            ))}
            {tabs.length === 0 && <span className="muted" style={{ padding: '10px 14px', fontSize: 10 }}>Open a file from the explorer to start editing.</span>}
          </div>

          {diffPath ? (
            <div className="diff-zone">
              <div className="diff-head">
                <span><GitCompare size={14} /> Diff: {diffPath} (original vs yours)</span>
                <span>
                  <button className="btn secondary small" onClick={() => void resolveConflict('theirs')}>Load disk</button>{' '}
                  <button className="btn primary small" onClick={() => void resolveConflict('mine')}>Keep mine</button>{' '}
                  <button className="btn secondary small" onClick={() => setDiffPath('')}>Close diff</button>
                </span>
              </div>
              <div className="monaco-wrap">
                <DiffPane original={diffOriginal} modified={(tabs.find((t) => t.path === diffPath)?.content || '')} language={langFor(diffPath)} settings={settings} />
              </div>
            </div>
          ) : (
            <>
              <div className="editor-breadcrumb">
                NEXORA <ChevronRight size={12} /> {activePath || 'No file open'}
                {activeTab && <span className="muted"> - {langFor(activePath)} - Ln {cursorInfo.line}, Col {cursorInfo.col}{isDirty(activeTab) ? ' - unsaved' : ''}</span>}
                <span className="breadcrumb-actions">
                  {activePath && <button className="icon-btn" title="Format document" aria-label="Format" onClick={() => void formatActive()}><Rows2 size={13} /></button>}
                  {activePath && <button className="icon-btn" title="Compare with HEAD" aria-label="Diff" onClick={() => void openDiff(activePath)}><GitCompare size={13} /></button>}
                  {activePath && <button className="icon-btn" title={splitOpen ? 'Close split' : 'Split editor'} aria-label="Split" onClick={() => (splitOpen ? setSplitOpen(false) : openInSplit(activePath))}><Columns2 size={13} /></button>}
                </span>
              </div>
              <div className={'editors-row ' + (splitOpen ? 'split' : '')}>
                <div className="monaco-wrap">
                  {activeTab ? (
                    <EditorPane path={activePath} value={activeTab.content} settings={settings}
                      onChange={(v) => setTabs((ts) => ts.map((t) => (t.path === activePath ? { ...t, content: v } : t)))}
                      onMount={onEditorMount} />
                  ) : (
                    <div className="editor-empty">
                      <Code2 size={30} />
                      <b>Open a file to start editing</b>
                      <span>Pair the agent, open a folder, then pick a file. Ctrl+P opens files and commands.</span>
                    </div>
                  )}
                </div>
                {splitOpen && splitTab && (
                  <div className="monaco-wrap split-pane">
                    <EditorPane path={splitPath} value={splitTab.content} settings={settings}
                      onChange={(v) => setTabs((ts) => ts.map((t) => (t.path === splitPath ? { ...t, content: v } : t)))}
                      onMount={(ed) => { splitEditorRef.current = ed; }} />
                  </div>
                )}
              </div>
              <div className="ide-status">
                <span>{gitInfo?.branch || (activeRoot ? 'local' : 'demo')}</span>
                <span>UTF-8</span><span>{activePath ? langFor(activePath) : '-'}</span>
                <span>Ln {cursorInfo.line}, Col {cursorInfo.col}</span>
                <span>{problems.length ? `${problems.length} problem(s)` : 'No problems'}</span>
              </div>
            </>
          )}
        </section>
      </div>

      <div className="ide-bottom">
        <div className="panel-tabs">
          {(['Problems', 'Output', 'Terminal', 'Debug Console', 'Source Control'] as PanelKind[]).map((p) => (
            <button className={panel === p ? 'selected' : ''} onClick={() => setPanel(p)} key={p}>
              {p}{p === 'Problems' && problems.length ? ` (${problems.length})` : ''}
            </button>
          ))}
          <span className="panel-tools">
            <button onClick={() => void startDev()} disabled={!activeRoot}>Start dev server</button>
            <button onClick={() => void loadTools()}>Detect tools</button>
            <button onClick={() => void refreshGit()} disabled={!activeRoot}>Refresh Git</button>
          </span>
        </div>
        <div className="terminal-content">
          <div className="terminal-toolbar">
            <b>{panel}</b>
            <button onClick={() => setOutput('')}><X size={13} /> Clear</button>
          </div>
          {panel === 'Output' && activeTab && (
            <div className="output-outline">
              <b style={{ fontSize: 10 }}>Outline</b>
              <OutlinePanel editorRef={editorRef} getSymbols={extractSymbols} />
            </div>
          )}
          <pre>{panelContent()}</pre>
          {panel === 'Terminal' && activeRoot && (
            <form className="terminal-input" onSubmit={(e) => { e.preventDefault(); void runCommand(terminalInput); setTerminalInput(''); }}>
              <span>PS NEXORA&gt;</span>
              <input value={terminalInput} onChange={(e) => setTerminalInput(e.target.value)} placeholder="git status - node --version - npm run build" aria-label="Terminal command" />
              <button type="submit" aria-label="Run command"><Play size={13} /></button>
            </form>
          )}
          {procs.length > 0 && (
            <div className="proc-list">
              {procs.map((p) => (
                <span key={p.id} className="proc-chip">
                  {p.command} [{p.status}]
                  {p.status === 'running' && <button className="icon-btn" onClick={() => void stopProc(p.id)} aria-label="Stop process"><X size={12} /></button>}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
