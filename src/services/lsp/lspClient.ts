/**
 * LSP client for the renderer process.
 * Handles document tracking and position conversion.
 */

const LANGUAGE_TO_SERVER: Record<string, string> = {
  typescript: "typescript",
  javascript: "typescript",
  python: "python",
  go: "go",
  rust: "rust",
};

const RIPWIRE_LANGUAGES = new Set([
  "c", "cpp", "objective-c", "java", "kotlin", "scala", "csharp", "ruby", "php", "elixir",
  "lua", "shell", "swift", "dart", "sql", "graphql", "proto", "sol", "hcl",
]);

const SERVER_CONFIGS: Record<string, { command: string; args: string[] }> = {
  typescript: { command: "typescript-language-server", args: ["--stdio"] },
  python: { command: "pyright-langserver", args: ["--stdio"] },
  go: { command: "gopls", args: [] },
  rust: { command: "rust-analyzer", args: [] },
  ripwire: { command: "ripwire-rs", args: ["--lsp"] },
};

// Document version tracking
const documentVersions = new Map<string, number>();
const openDocuments = new Set<string>();

function filePathToUri(filePath: string): string {
  return `file://${filePath}`;
}

function languageIdForLsp(language: string): string {
  const map: Record<string, string> = {
    typescript: "typescript",
    javascript: "javascript",
    python: "python",
    go: "go",
    rust: "rust",
    json: "json",
    html: "html",
    css: "css",
    scss: "scss",
    less: "less",
    markdown: "markdown",
    yaml: "yaml",
  };
  return map[language] || language;
}

export function getServerIdForLanguage(language: string): string | null {
  return LANGUAGE_TO_SERVER[language] || (RIPWIRE_LANGUAGES.has(language) ? "ripwire" : null);
}

export function getServerConfig(serverId: string) {
  return SERVER_CONFIGS[serverId] || null;
}

export async function openDocument(filePath: string, language: string, content: string) {
  const uri = filePathToUri(filePath);
  if (openDocuments.has(uri)) return;

  const serverId = getServerIdForLanguage(language);
  if (!serverId) return;

  openDocuments.add(uri);
  documentVersions.set(uri, 1);

  try {
    await window.lsp.notify(serverId, "textDocument/didOpen", {
      textDocument: {
        uri,
        languageId: languageIdForLsp(language),
        version: 1,
        text: content,
      },
    });
  } catch {
    // Server might not be running
  }
}

export async function closeDocument(filePath: string, language: string) {
  const uri = filePathToUri(filePath);
  if (!openDocuments.has(uri)) return;

  const serverId = getServerIdForLanguage(language);
  if (!serverId) return;

  openDocuments.delete(uri);
  documentVersions.delete(uri);

  try {
    await window.lsp.notify(serverId, "textDocument/didClose", {
      textDocument: { uri },
    });
  } catch {}
}

export async function changeDocument(filePath: string, language: string, content: string) {
  const uri = filePathToUri(filePath);
  const serverId = getServerIdForLanguage(language);
  if (!serverId || !openDocuments.has(uri)) return;

  const version = (documentVersions.get(uri) || 0) + 1;
  documentVersions.set(uri, version);

  try {
    await window.lsp.notify(serverId, "textDocument/didChange", {
      textDocument: { uri, version },
      contentChanges: [{ text: content }], // Full sync
    });
  } catch {}
}

// Position conversion: LSP uses 0-based, Monaco uses 1-based
export function toMonacoPosition(lspLine: number, lspChar: number) {
  return { lineNumber: lspLine + 1, column: lspChar + 1 };
}

export function toLspPosition(monacoLine: number, monacoColumn: number) {
  return { line: monacoLine - 1, character: monacoColumn - 1 };
}

export function toMonacoRange(lspRange: { start: { line: number; character: number }; end: { line: number; character: number } }) {
  return {
    startLineNumber: lspRange.start.line + 1,
    startColumn: lspRange.start.character + 1,
    endLineNumber: lspRange.end.line + 1,
    endColumn: lspRange.end.character + 1,
  };
}
