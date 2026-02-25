import type { Terminal, ILinkProvider, ILink } from "@xterm/xterm";
import { getDefaultStore } from "jotai";
import { openFileAtLineAtom, openFileAtom } from "../stores/editorStore";

const VALID_EXTENSIONS = new Set([
  "ts", "tsx", "js", "jsx", "json", "md", "css", "scss", "less",
  "html", "xml", "yaml", "yml", "py", "rb", "rs", "go", "dart",
  "java", "c", "cpp", "h", "hpp", "sh", "bash", "zsh", "sql",
  "graphql", "svg", "toml", "env", "gitignore", "dockerfile",
  "makefile", "txt", "cfg", "ini", "conf", "lock", "mjs", "cjs",
  "vue", "svelte", "astro", "mdx",
]);

// Match file paths with optional line:col
// Patterns: /absolute/path.ts:42:10, src/foo.ts:42, ./path.ts
const PATH_REGEX = /(?:^|\s|['"`(,])((\.{0,2}\/)?[\w./@-]+\.\w+)(?::(\d+)(?::(\d+))?)?/g;

function hasValidExtension(path: string): boolean {
  const ext = path.split(".").pop()?.toLowerCase();
  return ext ? VALID_EXTENSIONS.has(ext) : false;
}

function resolvePath(path: string, cwd: string): string {
  if (path.startsWith("/")) return path;
  // Strip leading ./
  const clean = path.startsWith("./") ? path.slice(2) : path;
  return `${cwd}/${clean}`;
}

export function createTerminalLinkProvider(
  term: Terminal,
  cwd: string
): ILinkProvider {
  return {
    provideLinks(lineNumber: number, callback: (links: ILink[] | undefined) => void) {
      const line = term.buffer.active.getLine(lineNumber - 1);
      if (!line) {
        callback(undefined);
        return;
      }

      const text = line.translateToString(true);
      const links: ILink[] = [];

      let match: RegExpExecArray | null;
      PATH_REGEX.lastIndex = 0;

      while ((match = PATH_REGEX.exec(text)) !== null) {
        const filePath = match[1];
        const lineNum = match[3] ? parseInt(match[3], 10) : undefined;
        const colNum = match[4] ? parseInt(match[4], 10) : undefined;

        if (!hasValidExtension(filePath)) continue;

        // Find the exact start position of the file path in the line
        const fullMatch = match[0];
        const prefixLen = fullMatch.length - filePath.length - (match[3] ? `:${match[3]}`.length : 0) - (match[4] ? `:${match[4]}`.length : 0);
        const startX = match.index + prefixLen;
        const linkText = filePath + (match[3] ? `:${match[3]}` : "") + (match[4] ? `:${match[4]}` : "");

        links.push({
          range: {
            start: { x: startX + 1, y: lineNumber },
            end: { x: startX + linkText.length + 1, y: lineNumber },
          },
          text: linkText,
          activate() {
            const resolved = resolvePath(filePath, cwd);
            const store = getDefaultStore();
            if (lineNum) {
              store.set(openFileAtLineAtom, {
                filePath: resolved,
                line: lineNum,
                column: colNum || 1,
              });
            } else {
              store.set(openFileAtom, resolved);
            }
          },
        });
      }

      callback(links.length > 0 ? links : undefined);
    },
  };
}
