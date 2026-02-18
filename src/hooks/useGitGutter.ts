import { useRef, useCallback } from "react";
import type { editor } from "monaco-editor";
import { computeGutterChanges, type GutterChange } from "../utils/lineDiff";

type GitResult = { stdout: string; stderr?: string; code?: number };

/**
 * Manages git gutter decorations (added/modified/deleted indicators)
 * in a Monaco editor instance.
 */
export function useGitGutter(filePath: string | undefined, directory: string) {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const headContentRef = useRef<string | null>(null);
  const decorationIdsRef = useRef<string[]>([]);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const getRelativePath = useCallback(() => {
    if (!filePath || !directory) return null;
    const normalizedDir = directory.endsWith("/") ? directory : directory + "/";
    if (filePath.startsWith(normalizedDir)) {
      return filePath.slice(normalizedDir.length);
    }
    return filePath;
  }, [filePath, directory]);

  const applyDecorations = useCallback((changes: GutterChange[]) => {
    const ed = editorRef.current;
    if (!ed) return;

    const decorations: editor.IModelDeltaDecoration[] = changes.map((change) => {
      const classMap = {
        added: "git-gutter-added",
        modified: "git-gutter-modified",
        deleted: "git-gutter-deleted",
      };
      return {
        range: {
          startLineNumber: change.startLine,
          startColumn: 1,
          endLineNumber: change.endLine,
          endColumn: 1,
        },
        options: {
          isWholeLine: change.type !== "deleted",
          linesDecorationsClassName: classMap[change.type],
        },
      };
    });

    decorationIdsRef.current = ed.deltaDecorations(
      decorationIdsRef.current,
      decorations
    );
  }, []);

  const computeAndApply = useCallback(
    (currentContent: string) => {
      const head = headContentRef.current;
      if (head === null) return;
      const changes = computeGutterChanges(head, currentContent);
      applyDecorations(changes);
    },
    [applyDecorations]
  );

  const fetchHeadContent = useCallback(async (): Promise<string | null> => {
    const relPath = getRelativePath();
    if (!relPath || !directory) return null;
    try {
      const result: GitResult = await window.cli.git(
        ["show", `HEAD:${relPath}`],
        directory
      );
      if (result.code && result.code !== 0) return null;
      return result.stdout;
    } catch {
      return null;
    }
  }, [getRelativePath, directory]);

  const onMount = useCallback(
    async (ed: editor.IStandaloneCodeEditor) => {
      editorRef.current = ed;
      decorationIdsRef.current = [];

      const headContent = await fetchHeadContent();
      if (headContent === null) {
        // New/untracked file — mark all lines as added
        headContentRef.current = "";
        const model = ed.getModel();
        if (model) {
          const lineCount = model.getLineCount();
          if (lineCount > 0) {
            applyDecorations([
              { type: "added", startLine: 1, endLine: lineCount },
            ]);
          }
        }
        return;
      }

      headContentRef.current = headContent;
      const model = ed.getModel();
      if (model) {
        computeAndApply(model.getValue());
      }
    },
    [fetchHeadContent, applyDecorations, computeAndApply]
  );

  const onContentChange = useCallback(
    (content: string) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        computeAndApply(content);
      }, 300);
    },
    [computeAndApply]
  );

  const onSave = useCallback(async () => {
    const headContent = await fetchHeadContent();
    if (headContent !== null) {
      headContentRef.current = headContent;
    }
    const ed = editorRef.current;
    if (ed) {
      const model = ed.getModel();
      if (model) {
        computeAndApply(model.getValue());
      }
    }
  }, [fetchHeadContent, computeAndApply]);

  return { onMount, onContentChange, onSave };
}
