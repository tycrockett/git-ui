import { useEffect, useRef } from "react";
import Editor, { DiffEditor } from "@monaco-editor/react";
import { useAtom } from "jotai";
import {
  updateContentAtom,
  saveFileAtom,
  closeEditorAtom,
  pendingRevealAtom,
} from "../../stores/editorStore";
import type { Tab } from "../../stores/editorStore";
import { registerTheme } from "../../services/monaco/monacoSetup";
import { themeAtom } from "../../stores/themeStore";
import type { editor } from "monaco-editor";

interface MonacoEditorProps {
  tab: Tab;
}

export function MonacoEditor({ tab }: MonacoEditorProps) {
  const [, updateContent] = useAtom(updateContentAtom);
  const [, saveFile] = useAtom(saveFileAtom);
  const [, closeEditor] = useAtom(closeEditorAtom);
  const [theme] = useAtom(themeAtom);
  const [pendingReveal, setPendingReveal] = useAtom(pendingRevealAtom);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const pendingCursorRef = useRef<{ position: { lineNumber: number; column: number } | null; scrollTop: number } | null>(null);

  // Restore cursor after format-on-save causes the library to re-apply content
  useEffect(() => {
    const pending = pendingCursorRef.current;
    if (!pending || !editorRef.current) return;
    pendingCursorRef.current = null;

    const ed = editorRef.current;
    const m = ed.getModel();
    if (pending.position && m) {
      const line = Math.min(pending.position.lineNumber, m.getLineCount());
      const maxCol = m.getLineMaxColumn(line);
      const col = Math.min(pending.position.column, maxCol);
      ed.setPosition({ lineNumber: line, column: col });
    }
    ed.setScrollTop(pending.scrollTop);
    ed.focus();
  });

  useEffect(() => {
    if (!pendingReveal || !editorRef.current) return;
    const ed = editorRef.current;
    ed.revealLineInCenter(pendingReveal.line);
    ed.setPosition({ lineNumber: pendingReveal.line, column: pendingReveal.column });
    ed.focus();
    setPendingReveal(null);
  }, [pendingReveal, setPendingReveal]);

  // Apply external content changes directly to the model, preserving cursor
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
      // External change — apply full replacement preserving cursor
      const position = ed.getPosition();
      const scrollTop = ed.getScrollTop();
      model.setValue(tab.content);
      if (position) {
        const line = Math.min(position.lineNumber, model.getLineCount());
        const maxCol = model.getLineMaxColumn(line);
        ed.setPosition({ lineNumber: line, column: Math.min(position.column, maxCol) });
      }
      ed.setScrollTop(scrollTop);
    }
    externalContentRef.current = tab.content;
  }, [tab.content, tab.isDirty]);

  useEffect(() => {
    return () => {
      editorRef.current = null;
    };
  }, []);

  const handleEditorMount = (ed: editor.IStandaloneCodeEditor, monaco: any) => {
    editorRef.current = ed;
    registerTheme(monaco);

    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      // Stash cursor position before save triggers a re-render
      pendingCursorRef.current = {
        position: ed.getPosition(),
        scrollTop: ed.getScrollTop(),
      };
      saveFile();
    });
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyW, () => {
      closeEditor();
    });
  };

  const handleDiffMount = (_ed: editor.IStandaloneDiffEditor, monaco: any) => {
    registerTheme(monaco);
  };

  if (tab.mode === "diff" && tab.diff) {
    return (
      <DiffEditor
        key={tab.filePath}
        original={tab.diff.original}
        modified={tab.diff.modified}
        language={tab.diff.language}
        theme={theme}
        onMount={handleDiffMount}
        options={{
          readOnly: true,
          minimap: { enabled: false },
          fontSize: 12,
          fontFamily: "'Share Tech Mono', monospace",
          scrollBeyondLastLine: false,
          renderSideBySide: true,
        }}
      />
    );
  }

  if (tab.mode === "file") {
    return (
      <Editor
        key={tab.filePath}
        value={tab.content}
        language={tab.language}
        theme={theme}
        onChange={(value) => {
          if (value !== undefined) updateContent(value);
        }}
        onMount={handleEditorMount}
        options={{
          minimap: { enabled: false },
          fontSize: 12,
          fontFamily: "'Share Tech Mono', monospace",
          scrollBeyondLastLine: true,
          automaticLayout: true,
          padding: { top: 4, bottom: 4 },
        }}
      />
    );
  }

  return null;
}
