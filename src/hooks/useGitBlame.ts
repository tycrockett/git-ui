import { useRef, useCallback } from "react";
import * as monaco from "monaco-editor";
import type { editor } from "monaco-editor";

type BlameInfo = {
  hash: string;
  author: string;
  date: string;
  summary: string;
};

type BlameMap = Map<number, BlameInfo>;

function parseLinePorcelainBlame(output: string): BlameMap {
  const map: BlameMap = new Map();
  const lines = output.split("\n");
  let hash = "";
  let finalLine = 0;
  let author = "";
  let date = "";
  let summary = "";

  for (const line of lines) {
    const headerMatch = line.match(/^([0-9a-f]{40})\s+\d+\s+(\d+)/);
    if (headerMatch) {
      hash = headerMatch[1].slice(0, 8);
      finalLine = parseInt(headerMatch[2], 10);
      author = "";
      date = "";
      summary = "";
      continue;
    }
    if (line.startsWith("author ")) {
      author = line.slice(7);
    } else if (line.startsWith("author-time ")) {
      const ts = parseInt(line.slice(12), 10);
      const d = new Date(ts * 1000);
      date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    } else if (line.startsWith("summary ")) {
      summary = line.slice(8);
    } else if (line.startsWith("\t") && finalLine > 0) {
      const isUncommitted = /^0+$/.test(hash);
      map.set(finalLine, {
        hash,
        author: isUncommitted ? "Uncommitted" : author,
        date,
        summary: isUncommitted ? "Uncommitted changes" : summary,
      });
    }
  }
  return map;
}

export function useGitBlame(filePath: string | undefined, directory: string) {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const blameDataRef = useRef<BlameMap | null>(null);
  const currentLineRef = useRef<number>(-1);
  const widgetRef = useRef<editor.IContentWidget | null>(null);
  const widgetNodeRef = useRef<HTMLDivElement | null>(null);
  const widgetLineRef = useRef<number>(0);

  const getRelativePath = useCallback(() => {
    if (!filePath || !directory) return null;
    const normalizedDir = directory.endsWith("/") ? directory : directory + "/";
    if (filePath.startsWith(normalizedDir)) {
      return filePath.slice(normalizedDir.length);
    }
    return filePath;
  }, [filePath, directory]);

  const hideWidget = useCallback(() => {
    const ed = editorRef.current;
    if (ed && widgetRef.current) {
      ed.removeContentWidget(widgetRef.current);
    }
  }, []);

  const showBlameForLine = useCallback((lineNumber: number, force?: boolean) => {
    const ed = editorRef.current;
    if (!ed || !blameDataRef.current) return;

    if (!force && lineNumber === currentLineRef.current) return;
    currentLineRef.current = lineNumber;

    const info = blameDataRef.current.get(lineNumber);
    if (!info) {
      hideWidget();
      return;
    }

    const truncatedSummary = info.summary.length > 60
      ? info.summary.slice(0, 60) + "…"
      : info.summary;
    const text = `${info.author} • ${info.date} — ${truncatedSummary}`;

    if (!widgetNodeRef.current) {
      const node = document.createElement("div");
      node.className = "git-blame-annotation";
      widgetNodeRef.current = node;
    }
    widgetNodeRef.current.textContent = text;
    widgetLineRef.current = lineNumber;

    if (!widgetRef.current) {
      widgetRef.current = {
        getId: () => "git-blame-widget",
        getDomNode: () => widgetNodeRef.current as HTMLElement,
        getPosition: () => {
          const model = ed.getModel();
          const line = widgetLineRef.current;
          return {
            position: { lineNumber: line, column: model ? model.getLineMaxColumn(line) : 1 },
            preference: [monaco.editor.ContentWidgetPositionPreference.EXACT],
          };
        },
      };
      ed.addContentWidget(widgetRef.current);
    } else {
      ed.layoutContentWidget(widgetRef.current);
    }
  }, [hideWidget]);

  const fetchBlameData = useCallback(async () => {
    const relPath = getRelativePath();
    if (!relPath || !directory) {
      blameDataRef.current = null;
      return;
    }

    try {
      const result = await window.cli.git(
        ["blame", "--line-porcelain", "--", relPath],
        directory
      );
      blameDataRef.current = parseLinePorcelainBlame(result.stdout);
    } catch (err) {
      blameDataRef.current = null;
      const msg = err instanceof Error ? err.message : String(err);
      if (/no such path|not a git repository/i.test(msg)) return;
      console.error("[git-blame] fetch failed:", err);
    }
  }, [getRelativePath, directory]);

  const onMount = useCallback((ed: editor.IStandaloneCodeEditor) => {
    editorRef.current = ed;

    ed.onDidChangeCursorPosition((e) => {
      if (blameDataRef.current) {
        showBlameForLine(e.position.lineNumber);
      }
    });

    ed.onDidChangeModelContent(() => {
      const pos = ed.getPosition();
      if (pos && blameDataRef.current) {
        showBlameForLine(pos.lineNumber, true);
      }
    });

    fetchBlameData().then(() => {
      const e = editorRef.current;
      if (!e || !blameDataRef.current) return;
      currentLineRef.current = -1;
      const pos = e.getPosition();
      if (pos) showBlameForLine(pos.lineNumber, true);
    });
  }, [fetchBlameData, showBlameForLine]);

  return { onMount };
}
