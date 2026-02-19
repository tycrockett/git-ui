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
  const enabledRef = useRef(false);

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
  }, []);

  const applyBlame = useCallback(async () => {
    const ed = editorRef.current;
    const relPath = getRelativePath();
    if (!ed || !relPath || !directory) return;

    try {
      const result = await window.cli.git(
        ["blame", "--porcelain", relPath],
        directory
      );
      if (result.code && result.code !== 0) return;

      const blameMap = parsePorcelainBlame(result.stdout);
      const decorations: editor.IModelDeltaDecoration[] = [];

      blameMap.forEach((info, lineNum) => {
        decorations.push({
          range: {
            startLineNumber: lineNum,
            startColumn: 1,
            endLineNumber: lineNum,
            endColumn: 1,
          },
          options: {
            after: {
              content: `  ${info.hash} ${info.author} ${info.date}`,
              inlineClassName: "git-blame-annotation",
            },
            isWholeLine: true,
          },
        });
      });

      decorationIdsRef.current = ed.deltaDecorations(
        decorationIdsRef.current,
        decorations
      );
    } catch {
      // not a git file or untracked
    }
  }, [getRelativePath, directory]);

  const toggle = useCallback(() => {
    enabledRef.current = !enabledRef.current;
    if (enabledRef.current) {
      applyBlame();
    } else {
      clearDecorations();
    }
  }, [applyBlame, clearDecorations]);

  const onMount = useCallback((ed: editor.IStandaloneCodeEditor) => {
    editorRef.current = ed;
  }, []);

  return { onMount, toggle, isEnabled: () => enabledRef.current };
}
