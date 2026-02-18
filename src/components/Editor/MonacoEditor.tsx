import { useEffect, useRef, useCallback, useMemo, memo } from "react";
import Editor, { DiffEditor } from "@monaco-editor/react";
import { useAtom } from "jotai";
import {
  updateContentAtom,
  saveFileAtom,
  closeEditorAtom,
  pendingRevealAtom,
} from "../../stores/editorStore";
import type { Tab } from "../../stores/editorStore";
import { registerTheme, registerDefinitionProvider } from "../../services/monaco/monacoSetup";
import { themeAtom } from "../../stores/themeStore";
import { settingsAtom } from "../../stores/directoryStore";
import { useGitGutter } from "../../hooks/useGitGutter";
import type { editor } from "monaco-editor";

// Per-tab view state cache — survives tab switches within a session
const viewStateCache = new Map<string, editor.ICodeEditorViewState>();

interface MonacoEditorProps {
  tab: Tab;
  visible: boolean;
}

export const MonacoEditor = memo(function MonacoEditor({ tab, visible }: MonacoEditorProps) {
  const [, updateContent] = useAtom(updateContentAtom);
  const [, saveFile] = useAtom(saveFileAtom);
  const [, closeEditor] = useAtom(closeEditorAtom);
  const [theme] = useAtom(themeAtom);
  const [settings] = useAtom(settingsAtom);
  const [pendingReveal, setPendingReveal] = useAtom(pendingRevealAtom);
  const gitGutter = useGitGutter(tab.filePath, settings.directory);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<any>(null);
  const lintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabKeyRef = useRef(tab.filePath ?? tab.id);
  tabKeyRef.current = tab.filePath ?? tab.id;

  // Freeze defaultValue so @monaco-editor/react's internal useCallback
  // (which depends on ALL props including defaultValue) is never recreated.
  const initialContentRef = useRef(tab.content);

  // Stable refs — declared early so handleEditorMount can use them
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const gitGutterRef = useRef(gitGutter);
  gitGutterRef.current = gitGutter;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const lintFile = useCallback(async (filePath: string, content: string, cwd: string) => {
    try {
      const result = await window.lint.eslint(filePath, content, cwd);
      const ed = editorRef.current;
      const m = monacoRef.current;
      if (!ed || !m) return;
      const model = ed.getModel();
      if (!model) return;
      if (!result.success || !result.diagnostics) {
        m.editor.setModelMarkers(model, "eslint", []);
        return;
      }
      const markers = result.diagnostics.map((d) => ({
        severity: d.severity === 2 ? m.MarkerSeverity.Error : m.MarkerSeverity.Warning,
        message: d.message,
        startLineNumber: d.startLine,
        startColumn: d.startCol,
        endLineNumber: d.endLine,
        endColumn: d.endCol,
      }));
      m.editor.setModelMarkers(model, "eslint", markers);
    } catch {
      // linting failure should never affect the editor
    }
  }, []);

  // Re-layout and focus when this tab becomes visible
  useEffect(() => {
    if (visible && editorRef.current) {
      editorRef.current.layout();
      editorRef.current.focus();
    }
  }, [visible]);

  useEffect(() => {
    if (!pendingReveal || !editorRef.current) return;
    const ed = editorRef.current;
    ed.revealLineInCenter(pendingReveal.line);
    ed.setPosition({ lineNumber: pendingReveal.line, column: pendingReveal.column });
    ed.focus();
    setPendingReveal(null);
  }, [pendingReveal, setPendingReveal]);

  // Apply external content changes (file watcher) to the model, preserving cursor.
  // During save, the Cmd+S handler already syncs the model via applyEdits,
  // so this effect is a no-op (content already matches).
  const externalContentRef = useRef(tab.content);
  useEffect(() => {
    const ed = editorRef.current;
    if (!ed) {
      externalContentRef.current = tab.content;
      return;
    }
    const model = ed.getModel();
    if (!model) {
      externalContentRef.current = tab.content;
      return;
    }
    const currentModelValue = model.getValue();
    if (tab.content !== currentModelValue && !tab.isDirty) {
      const position = ed.getPosition();
      const scrollTop = ed.getScrollTop();
      model.applyEdits([{ range: model.getFullModelRange(), text: tab.content }]);
      if (position) {
        const line = Math.min(position.lineNumber, model.getLineCount());
        const maxCol = model.getLineMaxColumn(line);
        ed.setPosition({ lineNumber: line, column: Math.min(position.column, maxCol) });
      }
      ed.setScrollTop(scrollTop);
      gitGutter.onContentChange(tab.content);
    }
    externalContentRef.current = tab.content;
  }, [tab.content, tab.isDirty]);

  useEffect(() => {
    return () => {
      const ed = editorRef.current;
      // Save view state before unmount so we can restore on tab switch back
      if (ed) {
        const vs = ed.saveViewState();
        if (vs) viewStateCache.set(tabKeyRef.current, vs);
      }
      if (lintTimerRef.current) clearTimeout(lintTimerRef.current);
      const m = monacoRef.current;
      if (m && ed) {
        const model = ed.getModel();
        if (model) m.editor.setModelMarkers(model, "eslint", []);
      }
      editorRef.current = null;
      monacoRef.current = null;
    };
  }, []);

  const handleEditorMount = useCallback((ed: editor.IStandaloneCodeEditor, monaco: any) => {
    editorRef.current = ed;
    monacoRef.current = monaco;
    registerTheme(monaco);
    registerDefinitionProvider(monaco);

    // Restore cached view state (scroll position, cursor, selection)
    const cachedKey = tabRef.current.filePath ?? tabRef.current.id;
    const cached = viewStateCache.get(cachedKey);
    if (cached) {
      ed.restoreViewState(cached);
    }

    // Git gutter decorations
    gitGutterRef.current.onMount(ed);

    // Lint on mount
    if (tabRef.current.filePath && settingsRef.current.directory) {
      lintFile(tabRef.current.filePath, tabRef.current.content, settingsRef.current.directory);
    }

    // F12 = Go to Definition (fallback for Cmd+Click)
    ed.addCommand(monaco.KeyCode.F12, () => {
      ed.trigger("keyboard", "editor.action.revealDefinition", null);
    });

    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, async () => {
      const position = ed.getPosition();
      const scrollTop = ed.getScrollTop();
      const formatted = await saveFile(tabRef.current.id);

      // Apply formatted content directly to the model (avoids model.setValue flash).
      // When the atom re-render fires, content already matches → effect is a no-op.
      const model = ed.getModel();
      if (model && typeof formatted === "string" && formatted !== model.getValue()) {
        model.applyEdits([{ range: model.getFullModelRange(), text: formatted }]);
      }

      // Restore cursor/scroll after format edit
      if (position && model) {
        const line = Math.min(position.lineNumber, model.getLineCount());
        const maxCol = model.getLineMaxColumn(line);
        ed.setPosition({ lineNumber: line, column: Math.min(position.column, maxCol) });
      }
      ed.setScrollTop(scrollTop);

      gitGutterRef.current.onSave();
      if (model && tabRef.current.filePath && settingsRef.current.directory) {
        lintFile(tabRef.current.filePath, model.getValue(), settingsRef.current.directory);
      }
    });
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyW, () => {
      closeEditor();
    });
  }, [saveFile, closeEditor, lintFile]);

  const handleDiffMount = useCallback((_ed: editor.IStandaloneDiffEditor, monaco: any) => {
    registerTheme(monaco);
  }, []);

  const handleChange = useCallback((value: string | undefined) => {
    const t = tabRef.current;
    if (value !== undefined && !t.isVirtual) {
      updateContent({ tabId: t.id, content: value });
      gitGutterRef.current.onContentChange(value);
      if (t.filePath && settingsRef.current.directory) {
        if (lintTimerRef.current) clearTimeout(lintTimerRef.current);
        lintTimerRef.current = setTimeout(() => {
          lintFile(t.filePath!, value, settingsRef.current.directory);
        }, 750);
      }
    }
  }, [updateContent, lintFile]);

  const editorOptions = useMemo(() => ({
    minimap: { enabled: false },
    fontSize: 12,
    fontFamily: "'JetBrains Mono', monospace",
    scrollBeyondLastLine: true,
    automaticLayout: true,
    padding: { top: 4, bottom: 4 },
    readOnly: tab.isVirtual,
  }), [tab.isVirtual]);

  const diffOptions = useMemo(() => ({
    readOnly: true,
    minimap: { enabled: false },
    fontSize: 12,
    fontFamily: "'JetBrains Mono', monospace",
    scrollBeyondLastLine: false,
    renderSideBySide: true,
  }), []);

  const containerStyle: React.CSSProperties = {
    position: "absolute",
    inset: 0,
    visibility: visible ? "visible" : "hidden",
  };

  if (tab.mode === "diff" && tab.diff) {
    return (
      <div style={containerStyle}>
        <DiffEditor
          original={tab.diff.original}
          modified={tab.diff.modified}
          language={tab.diff.language}
          theme={theme}
          onMount={handleDiffMount}
          options={diffOptions}
        />
      </div>
    );
  }

  if (tab.mode === "file") {
    return (
      <div style={containerStyle}>
        <Editor
          defaultValue={initialContentRef.current}
          language={tab.language}
          theme={theme}
          onChange={handleChange}
          onMount={handleEditorMount}
          options={editorOptions}
        />
      </div>
    );
  }

  return null;
});
