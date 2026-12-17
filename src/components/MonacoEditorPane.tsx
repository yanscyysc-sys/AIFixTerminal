import React, { useEffect, useRef, useState } from 'react';
import type * as MonacoNS from 'monaco-editor';
import {
  AITERM_DARK_PLUS_THEME,
  EDITOR_LANGUAGE_OPTIONS,
  ensureMonacoLanguage,
  loadMonaco
} from '../monacoSetup';
import { OpenEditorFile } from '../types';
import { FileIcon } from './FileIcons';
import {
  Download,
  Maximize2,
  Minimize2,
  Redo2,
  RefreshCw,
  Save,
  Search,
  Undo2,
  WrapText,
  X
} from 'lucide-react';

interface Props {
  files: OpenEditorFile[];
  activePath: string | null;
  heightPct: number;
  maximized: boolean;
  onSelectFile: (path: string) => void;
  onCloseFile: (path: string) => void;
  onChangeContent: (path: string, content: string) => void;
  onChangeEncoding: (path: string, encoding: string) => void;
  onChangeLanguage: (path: string, language: string) => void;
  onToggleEol: (path: string) => void;
  onSaveFile: (path: string) => Promise<void>;
  onReloadFile: (path: string) => Promise<void>;
  onDownloadFile: (path: string) => Promise<void>;
  onToggleMaximize: () => void;
  onHidePane: () => void;
}

export const MonacoEditorPane: React.FC<Props> = ({
  files,
  activePath,
  heightPct,
  maximized,
  onSelectFile,
  onCloseFile,
  onChangeContent,
  onChangeEncoding,
  onChangeLanguage,
  onToggleEol,
  onSaveFile,
  onReloadFile,
  onDownloadFile,
  onToggleMaximize,
  onHidePane
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<MonacoNS.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof MonacoNS | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const activePathRef = useRef<string | null>(activePath);
  const onSaveRef = useRef(onSaveFile);
  const onChangeRef = useRef(onChangeContent);
  const syncingRef = useRef(false);
  const [fontSize, setFontSize] = useState(13);
  const [wordWrap, setWordWrap] = useState(false);

  activePathRef.current = activePath;
  onSaveRef.current = onSaveFile;
  onChangeRef.current = onChangeContent;

  const activeFile = files.find((f) => f.path === activePath) || null;

  // Load offline VS Code Monaco Engine & mount editor once
  useEffect(() => {
    let disposed = false;
    let sub: MonacoNS.IDisposable | null = null;
    loadMonaco()
      .then((monaco) => {
        if (disposed || !containerRef.current) return;
        monacoRef.current = monaco;
        monaco.editor.setTheme(AITERM_DARK_PLUS_THEME);

        const editor = monaco.editor.create(containerRef.current, {
          value: '',
          language: 'plaintext',
          theme: AITERM_DARK_PLUS_THEME,
          automaticLayout: true,
          fontSize: 13,
          lineHeight: 20,
          fontFamily: "'Cascadia Code', 'JetBrains Mono', Consolas, monospace",
          fontLigatures: true,
          minimap: { enabled: true, renderCharacters: false, scale: 1 },
          scrollBeyondLastLine: false,
          smoothScrolling: true,
          tabSize: 4,
          wordWrap: 'off',
          renderWhitespace: 'boundary',
          bracketPairColorization: { enabled: true },
          guides: {
            indentation: true,
            bracketPairs: true,
            highlightActiveIndentation: true
          },
          cursorBlinking: 'smooth',
          cursorSmoothCaretAnimation: 'on',
          padding: { top: 8, bottom: 8 }
        });
        editorRef.current = editor;

        editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
          if (activePathRef.current) {
            onSaveRef.current(activePathRef.current);
          }
        });

        sub = editor.onDidChangeModelContent(() => {
          if (syncingRef.current) return;
          if (activePathRef.current) {
            onChangeRef.current(activePathRef.current, editor.getValue());
          }
        });
        setLoadError(null);
        setReady(true);
      })
      .catch((err) => {
        if (!disposed) {
          setLoadError(err?.message || 'Monaco 编辑器初始化失败');
        }
      });

    return () => {
      disposed = true;
      sub?.dispose();
      editorRef.current?.dispose();
      editorRef.current = null;
    };
  }, []);

  // Sync active file & eagerly load its language tokenizer for guaranteed VS Code Dark+ syntax colors
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!ready || !editor || !monaco || !activeFile) return;

    let cancelled = false;
    const apply = async () => {
      const lang = activeFile.language || 'plaintext';
      await ensureMonacoLanguage(monaco, lang);
      if (cancelled) return;
      const model = editor.getModel();
      if (!model) return;
      if (model.getValue() !== activeFile.content) {
        syncingRef.current = true;
        editor.setValue(activeFile.content);
        syncingRef.current = false;
      }
      monaco.editor.setTheme(AITERM_DARK_PLUS_THEME);
      monaco.editor.setModelLanguage(model, lang);
      // Guard against async onLanguage contribution overwriting our Dark+ shell tokenizer on first open
      if (lang === 'shell') {
        setTimeout(() => {
          if (!cancelled) {
            ensureMonacoLanguage(monaco, 'shell');
          }
        }, 120);
      }
    };
    apply();

    return () => {
      cancelled = true;
    };
  }, [ready, activeFile?.path, activeFile?.language, activeFile?.savedContent, activeFile?.encoding]);

  useEffect(() => {
    editorRef.current?.updateOptions({ fontSize });
  }, [fontSize]);

  useEffect(() => {
    editorRef.current?.updateOptions({ wordWrap: wordWrap ? 'on' : 'off' });
  }, [wordWrap]);

  if (!activeFile) return null;

  return (
    <section
      className="flex flex-col min-w-0 min-h-0 bg-[#111215]"
      style={{ height: maximized ? '100%' : `${heightPct}%` }}
    >
      {/* File Tabs Bar (VS Code Dark Modern style: hairline top accent on active tab, crisp file icon) */}
      <div className="h-[34px] shrink-0 bg-[#141518] border-b border-[#26282e] flex items-center justify-between pr-1.5 gap-2">
        <div className="flex items-stretch h-full min-w-0 overflow-x-auto whitespace-nowrap">
          {files.map((f) => {
            const isActive = f.path === activePath;
            return (
              <div
                key={f.path}
                onClick={() => onSelectFile(f.path)}
                title={f.path}
                className={`group relative flex items-center gap-1.5 px-3 text-xs cursor-pointer border-r border-[#26282e] transition-colors ${
                  isActive
                    ? 'bg-[#111215] text-[#eceef1] font-medium'
                    : 'bg-[#141518] text-[#8e939e] hover:bg-[#1b1c20] hover:text-[#d4d7de]'
                }`}
              >
                {isActive && <span className="absolute top-0 left-0 right-0 h-[2px] bg-[#3b82f6]" />}
                <FileIcon name={f.name} type="file" size={14} />
                <span className="max-w-[160px] truncate">{f.name}</span>
                {f.dirty && <span className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]" title="未保存 (Ctrl+S)" />}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseFile(f.path);
                  }}
                  className="ml-0.5 p-0.5 rounded hover:bg-[#2a2c34] text-[#7a808c] hover:text-[#eceef1] opacity-70 group-hover:opacity-100"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={onToggleMaximize}
            title={maximized ? '还原分屏' : '最大化编辑器'}
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#8e939e] hover:text-[#eceef1] flex items-center justify-center transition-colors"
          >
            {maximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={onHidePane}
            title="隐藏编辑器面板"
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#8e939e] hover:text-[#eceef1] flex items-center justify-center transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Pure Editor Action Toolbar (No AI code-analysis button) */}
      <div className="h-[32px] shrink-0 bg-[#141518] border-b border-[#26282e] px-2 flex items-center justify-between gap-2 overflow-x-auto whitespace-nowrap text-xs">
        <div className="flex items-center gap-0.5">
          <button
            onClick={() => editorRef.current?.trigger('toolbar', 'undo', null)}
            title="撤销 (Ctrl+Z)"
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#8e939e] hover:text-[#eceef1] flex items-center justify-center"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => editorRef.current?.trigger('toolbar', 'redo', null)}
            title="重做 (Ctrl+Y)"
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#8e939e] hover:text-[#eceef1] flex items-center justify-center"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onReloadFile(activeFile.path)}
            title="从服务器重新加载"
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#8e939e] hover:text-[#eceef1] flex items-center justify-center"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onSaveFile(activeFile.path)}
            title="保存并回传服务器 (Ctrl+S)"
            className={`px-2 h-6 rounded flex items-center gap-1 font-medium transition-colors ${
              activeFile.dirty
                ? 'bg-[#22c55e]/15 text-[#4ade80] hover:bg-[#22c55e]/25'
                : 'hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1]'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span className="text-[11px]">保存</span>
            {activeFile.dirty && <span className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]" />}
          </button>
          <button
            onClick={() => onDownloadFile(activeFile.path)}
            title="下载到本地"
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#8e939e] hover:text-[#eceef1] flex items-center justify-center"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-3.5 bg-[#26282e] mx-1" />

          <button
            onClick={() => setWordWrap((w) => !w)}
            title="自动换行开关"
            className={`w-6 h-6 rounded flex items-center justify-center ${
              wordWrap ? 'bg-[#22242a] text-[#3b82f6]' : 'text-[#8e939e] hover:bg-[#22242a] hover:text-[#eceef1]'
            }`}
          >
            <WrapText className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => editorRef.current?.getAction('actions.find')?.run()}
            title="查找与替换 (Ctrl+F)"
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#8e939e] hover:text-[#eceef1] flex items-center justify-center"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setFontSize((s) => Math.max(10, s - 1))}
            title="缩小字号"
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#8e939e] hover:text-[#eceef1] flex items-center justify-center font-mono"
          >
            −
          </button>
          <button
            onClick={() => setFontSize((s) => Math.min(22, s + 1))}
            title="放大字号"
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#8e939e] hover:text-[#eceef1] flex items-center justify-center font-mono"
          >
            +
          </button>

          <div className="w-px h-3.5 bg-[#26282e] mx-1" />

          <button
            onClick={() => onToggleEol(activeFile.path)}
            title="切换换行符 LF / CRLF"
            className="px-1.5 py-0.5 rounded hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1] font-mono text-[11px]"
          >
            {activeFile.eol}
          </button>
          <select
            value={activeFile.encoding}
            onChange={(e) => onChangeEncoding(activeFile.path, e.target.value)}
            title="切换编码重新读取"
            className="px-1.5 py-0.5 rounded bg-[#101114] border border-[#26282e] text-[11px] font-mono text-[#d4d7de] outline-none hover:border-[#353842]"
          >
            <option value="UTF-8">UTF-8</option>
            <option value="GBK">GBK</option>
            <option value="UTF-16">UTF-16</option>
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden xl:inline font-mono text-[11px] text-[#636873] truncate max-w-[260px]">
            {activeFile.path}
          </span>
          <select
            value={activeFile.language}
            onChange={(e) => onChangeLanguage(activeFile.path, e.target.value)}
            title="切换语法高亮语言"
            className="px-1.5 py-0.5 rounded bg-[#1b1c20] border border-[#26282e] text-[#9a9fa8] hover:text-[#eceef1] text-[11px] font-mono uppercase outline-none"
          >
            {EDITOR_LANGUAGE_OPTIONS.map((lang) => (
              <option key={lang} value={lang}>
                {lang.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Real Monaco Editor Container */}
      <div className="flex-1 min-h-0 w-full relative">
        {loadError && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#111215] text-xs text-[#f87171] p-4">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            <div>{loadError}</div>
          </div>
        )}
        <div ref={containerRef} className="w-full h-full" />
      </div>
    </section>
  );
};
