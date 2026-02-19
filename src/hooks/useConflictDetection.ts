import { useRef, useCallback } from "react";
import type { editor, languages } from "monaco-editor";

export type ConflictHunk = {
  startLine: number;    // <<<<<<< line
  separatorLine: number; // ======= line
  endLine: number;      // >>>>>>> line
};

function detectConflicts(content: string): ConflictHunk[] {
  const lines = content.split("\n");
  const hunks: ConflictHunk[] = [];
  let startLine = -1;
  let separatorLine = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("<<<<<<<")) {
      startLine = i + 1;
      separatorLine = -1;
    } else if (line.startsWith("=======") && startLine > 0) {
      separatorLine = i + 1;
    } else if (line.startsWith(">>>>>>>") && startLine > 0 && separatorLine > 0) {
      hunks.push({ startLine, separatorLine, endLine: i + 1 });
      startLine = -1;
      separatorLine = -1;
    }
  }
  return hunks;
}

export function useConflictDetection() {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<any>(null);
  const decorationIdsRef = useRef<string[]>([]);
  const codeLensProviderRef = useRef<{ dispose: () => void } | null>(null);
  const hunksRef = useRef<ConflictHunk[]>([]);

  const applyDecorations = useCallback((hunks: ConflictHunk[]) => {
    const ed = editorRef.current;
    if (!ed) return;

    const decorations: editor.IModelDeltaDecoration[] = [];
    for (const hunk of hunks) {
      // Current block (red background)
      decorations.push({
        range: {
          startLineNumber: hunk.startLine,
          startColumn: 1,
          endLineNumber: hunk.separatorLine - 1,
          endColumn: 1,
        },
        options: { isWholeLine: true, className: "conflict-current-block" },
      });
      // Incoming block (blue background)
      decorations.push({
        range: {
          startLineNumber: hunk.separatorLine + 1,
          startColumn: 1,
          endLineNumber: hunk.endLine,
          endColumn: 1,
        },
        options: { isWholeLine: true, className: "conflict-incoming-block" },
      });
    }
    decorationIdsRef.current = ed.deltaDecorations(decorationIdsRef.current, decorations);
  }, []);

  const resolveConflict = useCallback((hunk: ConflictHunk, choice: "current" | "incoming" | "both") => {
    const ed = editorRef.current;
    if (!ed) return;
    const model = ed.getModel();
    if (!model) return;

    const lines = model.getValue().split("\n");
    const currentLines = lines.slice(hunk.startLine, hunk.separatorLine - 2); // between <<<< and ====
    const incomingLines = lines.slice(hunk.separatorLine, hunk.endLine - 2); // between ==== and >>>>

    let replacement: string[];
    if (choice === "current") {
      replacement = currentLines;
    } else if (choice === "incoming") {
      replacement = incomingLines;
    } else {
      replacement = [...currentLines, ...incomingLines];
    }

    const range = {
      startLineNumber: hunk.startLine,
      startColumn: 1,
      endLineNumber: hunk.endLine,
      endColumn: model.getLineMaxColumn(hunk.endLine),
    };

    model.applyEdits([{
      range,
      text: replacement.join("\n"),
    }]);

    // Re-detect after resolution
    detect();
  }, []);

  const detect = useCallback(() => {
    const ed = editorRef.current;
    const m = monacoRef.current;
    if (!ed || !m) return;
    const model = ed.getModel();
    if (!model) return;

    const content = model.getValue();
    const hunks = detectConflicts(content);
    hunksRef.current = hunks;
    applyDecorations(hunks);

    // Register/update CodeLens
    if (codeLensProviderRef.current) {
      codeLensProviderRef.current.dispose();
    }

    if (hunks.length > 0) {
      codeLensProviderRef.current = m.languages.registerCodeLensProvider("*", {
        provideCodeLenses: () => {
          const lenses: languages.CodeLens[] = [];
          for (const hunk of hunksRef.current) {
            const range = { startLineNumber: hunk.startLine, startColumn: 1, endLineNumber: hunk.startLine, endColumn: 1 };
            lenses.push({
              range,
              command: { id: `conflict.acceptCurrent.${hunk.startLine}`, title: "Accept Current", arguments: [hunk, "current"] },
            });
            lenses.push({
              range,
              command: { id: `conflict.acceptIncoming.${hunk.startLine}`, title: "Accept Incoming", arguments: [hunk, "incoming"] },
            });
            lenses.push({
              range,
              command: { id: `conflict.acceptBoth.${hunk.startLine}`, title: "Accept Both", arguments: [hunk, "both"] },
            });
          }
          return { lenses, dispose: () => {} };
        },
      });
    }
  }, [applyDecorations]);

  const onMount = useCallback((ed: editor.IStandaloneCodeEditor, m: any) => {
    editorRef.current = ed;
    monacoRef.current = m;

    // Register command handlers for conflict resolution
    const handler = (_: any, hunk: ConflictHunk, choice: "current" | "incoming" | "both") => {
      resolveConflict(hunk, choice);
    };
    // Dynamic command registration for each conflict action
    ed.addCommand(0, handler, "conflict.resolve");

    detect();
  }, [detect, resolveConflict]);

  const onContentChange = useCallback(() => {
    detect();
  }, [detect]);

  return { onMount, onContentChange, resolveConflict };
}
