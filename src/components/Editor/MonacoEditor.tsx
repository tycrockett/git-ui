import { useEffect, useRef, useCallback, useMemo, memo } from "react";
import Editor, { DiffEditor } from "@monaco-editor/react";
import { useAtom } from "jotai";
import {
  updateContentAtom,
  saveAllDirtyAtom,
  closeEditorAtom,
  pendingRevealAtom,
  definitionLoadingAtom,
  definitionClickedAtom,
} from "../../stores/editorStore";
import type { Tab } from "../../stores/editorStore";
import { registerTheme, registerDefinitionProvider, registerEmmet } from "../../services/monaco/monacoSetup";
import { registerSnippetProviders } from "../../services/snippets/snippetProvider";
import { openDocument, closeDocument, changeDocument, getServerIdForLanguage } from "../../services/lsp/lspClient";
import { registerLspProviders } from "../../services/lsp/lspProviders";
import { startLspServerAtom, lspServerStatusAtom } from "../../stores/lspStore";
import { themeAtom } from "../../stores/themeStore";
import { settingsAtom } from "../../stores/directoryStore";
import { useGitGutter } from "../../hooks/useGitGutter";
import { useGitBlame } from "../../hooks/useGitBlame";
import { useConflictDetection } from "../../hooks/useConflictDetection";
import { getDefaultStore } from "jotai";
import { toggleBreakpointAtom, breakpointsAtom } from "../../stores/debugStore";
import type { editor } from "monaco-editor";
import { watchSelection } from "../../services/mcpSelection";

// Per-tab view state cache — survives tab switches within a session
const viewStateCache = new Map<string, editor.ICodeEditorViewState>();

interface MonacoEditorProps {
  tab: Tab;
  visible: boolean;
  groupActive: boolean;
}

export const MonacoEditor = memo(function MonacoEditor({ tab, visible, groupActive }: MonacoEditorProps) {
  const [, updateContent] = useAtom(updateContentAtom);
  const [, saveAllDirty] = useAtom(saveAllDirtyAtom);
  const [, closeEditor] = useAtom(closeEditorAtom);
  const [theme] = useAtom(themeAtom);
  const [settings] = useAtom(settingsAtom);
  const [pendingReveal, setPendingReveal] = useAtom(pendingRevealAtom);
  const gitGutter = useGitGutter(tab.filePath, settings.directory);
  const gitBlame = useGitBlame(tab.filePath, settings.directory);
  const conflictDetection = useConflictDetection();
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<any>(null);
  const lintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabKeyRef = useRef(tab.filePath ?? tab.id);
  tabKeyRef.current = tab.filePath ?? tab.id;

  const bpDecorationIdsRef = useRef<string[]>([]);

  // Freeze defaultValue so @monaco-editor/react's internal useCallback
  // (which depends on ALL props including defaultValue) is never recreated.
  const initialContentRef = useRef(tab.content);

  // Stable refs — declared early so handleEditorMount can use them
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const gitGutterRef = useRef(gitGutter);
  gitGutterRef.current = gitGutter;
  const gitBlameRef = useRef(gitBlame);
  gitBlameRef.current = gitBlame;
  const conflictRef = useRef(conflictDetection);
  conflictRef.current = conflictDetection;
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
    if (!visible || !editorRef.current) return;
    editorRef.current.layout();
    // Inactive columns must not grab focus — the last one to mount would win.
    if (groupActive) editorRef.current.focus();
  }, [visible, groupActive]);

  useEffect(() => {
    if (!pendingReveal || !editorRef.current) return;
    if (pendingReveal.filePath !== tab.filePath) return;
    const ed = editorRef.current;
    ed.revealLineInCenter(pendingReveal.line);
    ed.setPosition({ lineNumber: pendingReveal.line, column: pendingReveal.column });
    ed.focus();
    setPendingReveal(null);
  }, [pendingReveal, setPendingReveal, tab.filePath]);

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

  // Breakpoint decorations — subscribe to Jotai store directly
  useEffect(() => {
    const store = getDefaultStore();
    const applyBpDecorations = () => {
      const ed = editorRef.current;
      if (!ed) return;
      const bps = store.get(breakpointsAtom);
      const fileBps = bps.filter((bp) => bp.filePath === tabRef.current.filePath);
      const decorations: editor.IModelDeltaDecoration[] = fileBps.map((bp) => ({
        range: { startLineNumber: bp.line, startColumn: 1, endLineNumber: bp.line, endColumn: 1 },
        options: { isWholeLine: false, glyphMarginClassName: "breakpoint-glyph" },
      }));
      bpDecorationIdsRef.current = ed.deltaDecorations(bpDecorationIdsRef.current, decorations);
    };
    const unsub = store.sub(breakpointsAtom, applyBpDecorations);
    // Apply immediately in case breakpoints were set before mount
    applyBpDecorations();
    return unsub;
  }, []);

  // Inline spinner at the clicked word while go-to-definition is searching.
  // Only show after an actual Cmd+click or F12, not on Cmd+hover previews.
  // Appended directly to the editor's overflow-guard container for reliable positioning.
  const defNodeRef = useRef<HTMLDivElement | null>(null);
  const defClickedRef = useRef(false);
  useEffect(() => {
    const store = getDefaultStore();

    const node = document.createElement("div");
    node.style.cssText =
      "display:none;position:absolute;z-index:100;align-items:center;justify-content:center;" +
      "width:20px;height:20px;border-radius:5px;pointer-events:none;" +
      "background:var(--theme-bg-lighter);";
    node.innerHTML =
      `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 256 256" style="animation:spin 1.2s linear infinite;color:var(--theme-fg-faint)">` +
      `<path fill="currentColor" d="M140,32V64a12,12,0,0,1-24,0V32a12,12,0,0,1,24,0Zm33.25,62.75a12,12,0,0,0,8.49-3.52L204.37,68.6a12,12,0,0,0-17-17L164.77,74.26a12,12,0,0,0,8.48,20.49ZM224,116H192a12,12,0,0,0,0,24h32a12,12,0,0,0,0-24Zm-42.26,48.77a12,12,0,1,0-17,17l22.63,22.63a12,12,0,0,0,17-17ZM128,180a12,12,0,0,0-12,12v32a12,12,0,0,0,24,0V192A12,12,0,0,0,128,180ZM74.26,164.77,51.63,187.4a12,12,0,0,0,17,17l22.63-22.63a12,12,0,1,0-17-17ZM76,128a12,12,0,0,0-12-12H32a12,12,0,0,0,0,24H64A12,12,0,0,0,76,128ZM91.37,91.23a12,12,0,0,0,17-17L85.74,51.63a12,12,0,0,0-17,17Z"/>` +
      `</svg>`;
    defNodeRef.current = node;

    const update = () => {
      const ed = editorRef.current;
      if (!ed) return;
      const loading = store.get(definitionLoadingAtom);

      if (!loading) {
        defClickedRef.current = false;
        store.set(definitionClickedAtom, false);
        node.style.display = "none";
        return;
      }

      if (!defClickedRef.current) return;
      if (loading.filePath !== tabRef.current.filePath) return;

      // Ensure node is in the editor DOM
      const container = ed.getDomNode()?.querySelector(".overflow-guard");
      if (container && !container.contains(node)) {
        container.appendChild(node);
      }

      const top = ed.getTopForLineNumber(loading.line);
      const scrollTop = ed.getScrollTop();
      const left = ed.getOffsetForColumn(loading.line, loading.column);
      const scrollLeft = ed.getScrollLeft();
      const layoutInfo = ed.getLayoutInfo();
      const lineHeight = ed.getOption(/* lineHeight */ 66);

      node.style.top = `${top - scrollTop}px`;
      node.style.left = `${left - scrollLeft + layoutInfo.contentLeft - 24}px`;
      node.style.display = "flex";
    };

    const unsub = store.sub(definitionLoadingAtom, update);
    return () => {
      unsub();
      if (defNodeRef.current?.parentNode) {
        defNodeRef.current.parentNode.removeChild(defNodeRef.current);
      }
      defNodeRef.current = null;
    };
  }, []);

  useEffect(() => {
    return () => {
      const ed = editorRef.current;
      // Save view state before unmount so we can restore on tab switch back
      if (ed) {
        const vs = ed.saveViewState();
        if (vs) viewStateCache.set(tabKeyRef.current, vs);
      }
      // Close LSP document
      const t = tabRef.current;
      if (t.filePath && t.language) {
        closeDocument(t.filePath, t.language);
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
    registerEmmet(monaco);
    registerSnippetProviders(monaco);

    // Restore cached view state (scroll position, cursor, selection)
    const cachedKey = tabRef.current.filePath ?? tabRef.current.id;
    const cached = viewStateCache.get(cachedKey);
    if (cached) {
      ed.restoreViewState(cached);
    }

    // Git gutter decorations
    gitGutterRef.current.onMount(ed);

    // Git blame
    gitBlameRef.current.onMount(ed);

    // Conflict detection
    conflictRef.current.onMount(ed, monaco);

    // LSP integration — spawn the language server (idempotent across editors).
    // Only register Monaco providers / open the document once the server is
    // actually running, so a missing language-server binary degrades silently
    // instead of firing requests that reject with "server not running".
    const currentTab = tabRef.current;
    const cwd = settingsRef.current.directory;
    if (currentTab.filePath && currentTab.language && cwd) {
      const serverId = getServerIdForLanguage(currentTab.language);
      if (serverId) {
        const { filePath, language, content } = currentTab;
        const store = getDefaultStore();
        store.set(startLspServerAtom, { serverId, cwd }).then(() => {
          if (store.get(lspServerStatusAtom)[serverId] !== "running") return;
          registerLspProviders(monaco, language);
          openDocument(filePath, language, content);
        });
      }
    }

    // Lint on mount
    if (tabRef.current.filePath && settingsRef.current.directory) {
      lintFile(tabRef.current.filePath, tabRef.current.content, settingsRef.current.directory);
    }

    // Apply any pending reveal that was set before this editor mounted
    const reveal = getDefaultStore().get(pendingRevealAtom);
    if (reveal && reveal.filePath === tabRef.current.filePath) {
      ed.revealLineInCenter(reveal.line);
      ed.setPosition({ lineNumber: reveal.line, column: reveal.column });
      ed.focus();
      getDefaultStore().set(pendingRevealAtom, null);
    }

    // F12 = Go to Definition (fallback for Cmd+Click)
    ed.addCommand(monaco.KeyCode.F12, () => {
      defClickedRef.current = true;
      getDefaultStore().set(definitionClickedAtom, true);
      ed.trigger("keyboard", "editor.action.revealDefinition", null);
    });

    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, async () => {
      const position = ed.getPosition();
      const scrollTop = ed.getScrollTop();
      const results = await saveAllDirty();
      const formatted = results.get(tabRef.current.id);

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
    watchSelection(ed, () =>
      tabRef.current.isVirtual ? undefined : tabRef.current.filePath || undefined,
    );

    // Track Cmd+click so the definition spinner only shows on click, not hover
    ed.onMouseDown((e: any) => {
      if (e.event?.metaKey || e.event?.ctrlKey) {
        defClickedRef.current = true;
        getDefaultStore().set(definitionClickedAtom, true);
      }
      // Breakpoint glyph margin clicks
      if (e.target?.type === 2 /* GUTTER_GLYPH_MARGIN */) {
        const line = e.target.position?.lineNumber;
        const fp = tabRef.current.filePath;
        if (line && fp) {
          getDefaultStore().set(toggleBreakpointAtom, { filePath: fp, line });
        }
      }
    });
  }, [saveAllDirty, closeEditor, lintFile]);

  const handleDiffMount = useCallback((_ed: editor.IStandaloneDiffEditor, monaco: any) => {
    registerTheme(monaco);
  }, []);

  const handleChange = useCallback((value: string | undefined) => {
    const t = tabRef.current;
    if (value !== undefined && !t.isVirtual) {
      updateContent({ tabId: t.id, content: value });
      gitGutterRef.current.onContentChange(value);
      conflictRef.current.onContentChange();
      if (t.filePath && t.language) {
        changeDocument(t.filePath, t.language, value);
      }
      if (t.filePath && settingsRef.current.directory) {
        if (lintTimerRef.current) clearTimeout(lintTimerRef.current);
        lintTimerRef.current = setTimeout(() => {
          lintFile(t.filePath!, value, settingsRef.current.directory);
        }, 750);
      }
    }
  }, [updateContent, lintFile]);

  const editorOptions = useMemo(() => {
    const langOverrides = settings.languages?.[tab.language] || {};
    return {
      minimap: { enabled: !!settings.minimap },
      fontSize: langOverrides.fontSize || 12,
      fontFamily: "'JetBrains Mono', monospace",
      scrollBeyondLastLine: true,
      automaticLayout: true,
      padding: { top: 4, bottom: 4 },
      readOnly: tab.isVirtual,
      bracketPairColorization: { enabled: true },
      guides: { bracketPairs: true, indentation: true },
      stickyScroll: { enabled: true },
      glyphMargin: true,
      tabSize: langOverrides.tabSize,
      insertSpaces: langOverrides.insertSpaces,
    };
  }, [tab.isVirtual, tab.language, settings.minimap, settings.languages]);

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
