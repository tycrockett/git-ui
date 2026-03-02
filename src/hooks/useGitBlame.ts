import { useRef, useCallback } from "react";
import type { editor } from "monaco-editor";

type BlameInfo = {
  hash: string;
  author: string;
  date: string;
  summary: string;
};

type BlameMap = Map<number, BlameInfo>;

function parsePorcelainBlame(output: string): BlameMap {
  const map: BlameMap = new Map();
  const lines = output.split("\n");
  let currentLine = 0;
  let currentHash = "";
  let author = "";
  let date = "";
  let summary = "";
  const commitCache = new Map<string, { author: string; date: string; summary: string }>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Line starting with 40 hex chars followed by line numbers
    const headerMatch = line.match(/^([0-9a-f]{40})\s+\d+\s+(\d+)/);
    if (headerMatch) {
      currentHash = headerMatch[1].slice(0, 8);
      currentLine = parseInt(headerMatch[2], 10);
      const cached = commitCache.get(headerMatch[1]);
      if (cached) {
        author = cached.author;
        date = cached.date;
        summary = cached.summary;
      } else {
        author = "";
        date = "";
        summary = "";
      }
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
    } else if (line.startsWith("\t")) {
      // Content line — commit block is complete
      if (currentLine > 0) {
        map.set(currentLine, { hash: currentHash, author, date, summary });
        // Cache for repeat hashes
        const fullHash = lines.find((l) => l.startsWith(currentHash))?.split(" ")[0];
        if (fullHash && !commitCache.has(fullHash)) {
          commitCache.set(fullHash, { author, date, summary });
        }
      }
    }
  }
  return map;
}

export function useGitBlame(filePath: string | undefined, directory: string) {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const decorationIdsRef = useRef<string[]>([]);
  const enabledRef = useRef(true);
  const blameDataRef = useRef<BlameMap | null>(null);
  const currentLineRef = useRef<number>(-1);

  const getRelativePath = useCallback(() => {
    if (!filePath || !directory) return null;
    const normalizedDir = directory.endsWith("/") ? directory : directory + "/";
    if (filePath.startsWith(normalizedDir)) {
      return filePath.slice(normalizedDir.length);
    }
    return filePath;
  }, [filePath, directory]);

  const clearDecorations = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return;
    decorationIdsRef.current = ed.deltaDecorations(decorationIdsRef.current, []);
    currentLineRef.current = -1;
  }, []);

  const showBlameForLine = useCallback((lineNumber: number) => {
    const ed = editorRef.current;
    if (!ed || !blameDataRef.current) return;

    if (lineNumber === currentLineRef.current) return;
    currentLineRef.current = lineNumber;

    const info = blameDataRef.current.get(lineNumber);
    if (!info) {
      decorationIdsRef.current = ed.deltaDecorations(decorationIdsRef.current, []);
      return;
    }

    const truncatedSummary = info.summary.length > 50
      ? info.summary.slice(0, 50) + "…"
      : info.summary;

    decorationIdsRef.current = ed.deltaDecorations(decorationIdsRef.current, [
      {
        range: {
          startLineNumber: lineNumber,
          startColumn: 1,
          endLineNumber: lineNumber,
          endColumn: 1,
        },
        options: {
          after: {
            content: `  ${info.author}, ${info.date} \u2014 ${truncatedSummary}`,
            inlineClassName: "git-blame-annotation",
          },
          isWholeLine: true,
        },
      },
    ]);
  }, []);

  const fetchBlameData = useCallback(async () => {
    const relPath = getRelativePath();
    if (!relPath || !directory) {
      console.warn("[git-blame] skipped: relPath=", relPath, "directory=", directory);
      return;
    }

    try {
      const result = await window.cli.git(
        ["blame", "--porcelain", relPath],
        directory
      );
      if (result.code && result.code !== 0) {
        console.warn("[git-blame] non-zero exit:", result.code, result.stderr);
        blameDataRef.current = null;
        return;
      }
      blameDataRef.current = parsePorcelainBlame(result.stdout);
      console.log("[git-blame] loaded", blameDataRef.current.size, "lines for", relPath);
    } catch (err) {
      console.warn("[git-blame] fetch failed:", err);
      blameDataRef.current = null;
    }
  }, [getRelativePath, directory]);

  const onMount = useCallback((ed: editor.IStandaloneCodeEditor) => {
    editorRef.current = ed;

    // Listen for cursor position changes to show blame for the current line
    ed.onDidChangeCursorPosition((e) => {
      if (enabledRef.current && blameDataRef.current) {
        showBlameForLine(e.position.lineNumber);
      }
    });

    // Fetch blame data, then show for the initial cursor position
    fetchBlameData().then(() => {
      if (enabledRef.current && editorRef.current) {
        const pos = editorRef.current.getPosition();
        if (pos) showBlameForLine(pos.lineNumber);
      }
    });
  }, [fetchBlameData, showBlameForLine]);

  const toggle = useCallback(() => {
    enabledRef.current = !enabledRef.current;
    console.log("[git-blame] toggled:", enabledRef.current);
    if (!enabledRef.current) {
      clearDecorations();
    } else {
      // Re-fetch and show for current line
      fetchBlameData().then(() => {
        const ed = editorRef.current;
        if (ed && enabledRef.current) {
          const pos = ed.getPosition();
          if (pos) showBlameForLine(pos.lineNumber);
        }
      });
    }
  }, [clearDecorations, fetchBlameData, showBlameForLine]);

  return { onMount, toggle, isEnabled: () => enabledRef.current };
}
