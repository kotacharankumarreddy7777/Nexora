import * as monaco from 'monaco-editor';
import { loader } from '@monaco-editor/react';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';

let configured = false;

export function setupMonaco(): void {
  if (configured) return;
  configured = true;
  self.MonacoEnvironment = {
    getWorker(_moduleId: string, label: string) {
      if (label === 'json') return new jsonWorker();
      if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker();
      if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker();
      if (label === 'typescript' || label === 'javascript') return new tsWorker();
      return new editorWorker();
    },
  };
  loader.config({ monaco });

  // Built-in TS/JS IntelliSense + diagnostics (worker-backed in the browser).
  try {
    const ts = (monaco.languages as unknown as { typescript?: {
      typescriptDefaults?: { setCompilerOptions: (o: Record<string, unknown>) => void; setDiagnosticsOptions: (o: Record<string, unknown>) => void };
      javascriptDefaults?: { setDiagnosticsOptions: (o: Record<string, unknown>) => void };
      ScriptTarget?: { ES2020: number };
      ModuleResolutionKind?: { NodeJs: number };
      JsxEmit?: { React: number };
    } }).typescript;
    if (ts) {
      ts.typescriptDefaults?.setCompilerOptions({
        target: ts.ScriptTarget?.ES2020 ?? 7,
        allowNonTsExtensions: true,
        moduleResolution: ts.ModuleResolutionKind?.NodeJs ?? 2,
        jsx: ts.JsxEmit?.React ?? 2,
      });
      ts.typescriptDefaults?.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false });
      ts.javascriptDefaults?.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false });
    }
  } catch { /* language workers optional */ }
}
