import React, { useEffect, useRef } from 'react';
import * as monaco from 'monaco-editor';
import { DiffEditor, Editor } from '@monaco-editor/react';

export type EditorSettings = {
  fontSize: number;
  fontFamily: string;
  minimap: boolean;
  wordWrap: 'on' | 'off';
  tabSize: number;
  theme: string;
  multiCursorModifier: 'alt' | 'ctrlCmd';
  formatOnSave: boolean;
  folding: boolean;
  breadcrumbs: boolean;
  smoothScrolling: boolean;
};

export const DEFAULT_SETTINGS: EditorSettings = {
  fontSize: 13,
  fontFamily: 'Geist Mono, monospace',
  minimap: true,
  wordWrap: 'on',
  tabSize: 2,
  theme: 'md1106-light',
  multiCursorModifier: 'alt',
  formatOnSave: false,
  folding: true,
  breadcrumbs: true,
  smoothScrolling: true,
};

export function langFor(p: string): string {
  if (p.endsWith('.tsx') || p.endsWith('.ts')) return 'typescript';
  if (p.endsWith('.js') || p.endsWith('.jsx') || p.endsWith('.mjs')) return 'javascript';
  if (p.endsWith('.json')) return 'json';
  if (p.endsWith('.md')) return 'markdown';
  if (p.endsWith('.css')) return 'css';
  if (p.endsWith('.scss')) return 'scss';
  if (p.endsWith('.html')) return 'html';
  if (p.endsWith('.py')) return 'python';
  if (p.endsWith('.cs')) return 'csharp';
  if (p.endsWith('.java')) return 'java';
  if (p.endsWith('.yml') || p.endsWith('.yaml')) return 'yaml';
  if (p.endsWith('.xml')) return 'xml';
  if (p.endsWith('.sh')) return 'shell';
  return 'plaintext';
}

let themesDefined = false;
export function defineThemes() {
  if (themesDefined) return;
  themesDefined = true;
  monaco.editor.defineTheme('md1106-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '718174', fontStyle: 'italic' },
      { token: 'keyword', foreground: '0e7f00', fontStyle: 'bold' },
      { token: 'string', foreground: '9a5b00' },
      { token: 'number', foreground: '0b66c3' },
      { token: 'type', foreground: '2e6b21' },
    ],
    colors: {
      'editor.background': '#ffffff',
      'editor.lineHighlightBackground': '#f0f7ed',
      'editorCursor.foreground': '#0e7f00',
      'editor.selectionBackground': '#c7edbe88',
    },
  });
  monaco.editor.defineTheme('md1106-soft', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '8a998c', fontStyle: 'italic' },
      { token: 'keyword', foreground: '108a00' },
    ],
    colors: {
      'editor.background': '#fcfefb',
      'editor.lineHighlightBackground': '#eef6ea',
      'editorCursor.foreground': '#108a00',
    },
  });
  monaco.editor.defineTheme('md1106-contrast', {
    base: 'vs',
    inherit: true,
    rules: [{ token: 'comment', foreground: '525D66', fontStyle: 'italic' }],
    colors: {
      'editor.background': '#ffffff',
      'editorLineNumber.foreground': '#525D66',
      'editorCursor.foreground': '#111d14',
    },
  });
}

export function baseOptions(s: EditorSettings): monaco.editor.IStandaloneEditorConstructionOptions {
  return {
    fontSize: s.fontSize,
    fontFamily: s.fontFamily,
    minimap: { enabled: s.minimap },
    automaticLayout: true,
    wordWrap: s.wordWrap,
    scrollBeyondLastLine: false,
    padding: { top: 14 },
    tabSize: s.tabSize,
    multiCursorModifier: s.multiCursorModifier === 'alt' ? ('alt' as const) : ('ctrlCmd' as const),
    folding: s.folding,
    foldingHighlight: true,
    smoothScrolling: s.smoothScrolling,
    renderLineHighlight: 'all',
    selectionHighlight: true,
    occurrencesHighlight: 'singleFile',
    autoIndent: 'full',
    formatOnType: true,
    formatOnPaste: true,
    suggest: { showSnippets: true },
    quickSuggestions: { other: true, comments: false, strings: true },
  };
}

export function EditorPane({ path, value, settings, onChange, onMount }: {
  path: string;
  value: string;
  settings: EditorSettings;
  onChange: (v: string) => void;
  onMount?: (editor: monaco.editor.IStandaloneCodeEditor, mon: typeof monaco) => void;
}) {
  return (
    <Editor
      height="100%"
      language={langFor(path)}
      theme={settings.theme}
      value={value}
      onChange={(v) => onChange(v || '')}
      onMount={(editor, mon) => onMount?.(editor, mon)}
      options={baseOptions(settings)}
    />
  );
}

export function DiffPane({ original, modified, language, settings }: {
  original: string;
  modified: string;
  language: string;
  settings: EditorSettings;
}) {
  return (
    <DiffEditor
      height="100%"
      language={language}
      theme={settings.theme}
      original={original}
      modified={modified}
      options={{
        readOnly: true,
        minimap: { enabled: false },
        automaticLayout: true,
        fontSize: settings.fontSize,
        fontFamily: settings.fontFamily,
      }}
    />
  );
}

export function OutlinePanel({ editorRef, getSymbols }: {
  editorRef: React.RefObject<monaco.editor.IStandaloneCodeEditor | null>;
  getSymbols: (model: monaco.editor.ITextModel) => { name: string; kind: string; line: number }[];
}) {
  const [, force] = React.useState(0);
  const [items, setItems] = React.useState<{ name: string; kind: string; line: number }[]>([]);
  useEffect(() => {
    const id = window.setInterval(() => {
      const ed = editorRef.current;
      if (!ed) return;
      const model = ed.getModel();
      if (!model) return;
      const next = getSymbols(model);
      setItems((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      force((x) => x + 1);
    }, 1200);
    return () => window.clearInterval(id);
  }, [editorRef, getSymbols]);
  if (!items.length) return <p className="muted" style={{ fontSize: 10, padding: '6px 2px' }}>No symbols yet — open a code file.</p>;
  return (
    <div className="outline-list">
      {items.map((s, i) => (
        <button
          key={i}
          className="outline-item"
          onClick={() => {
            const ed = editorRef.current;
            if (!ed) return;
            ed.revealLineInCenter(s.line);
            ed.setPosition({ lineNumber: s.line, column: 1 });
            ed.focus();
          }}
        >
          <span className="outline-kind">{s.kind}</span>
          <span>{s.name}</span>
          <small>L{s.line}</small>
        </button>
      ))}
    </div>
  );
}

export function extractSymbols(model: monaco.editor.ITextModel): { name: string; kind: string; line: number }[] {
  const out: { name: string; kind: string; line: number }[] = [];
  const text = model.getValue().split(/\r?\n/);
  const patterns: [RegExp, string][] = [
    [/^\s*(?:export\s+)?(?:default\s+)?function\s+([A-Za-z_$][\w$]*)/, 'fn'],
    [/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/, 'var'],
    [/^\s*(?:export\s+)?(?:class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/, 'type'],
    [/^\s*(?:public|private|protected)?\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/, 'method'],
    [/^\s*#+\s+(.+)/, 'md'],
  ];
  text.forEach((line, idx) => {
    for (const [re, kind] of patterns) {
      const m = line.match(re);
      if (m) { out.push({ name: m[1].trim(), kind, line: idx + 1 }); break; }
    }
  });
  return out.slice(0, 120);
}
