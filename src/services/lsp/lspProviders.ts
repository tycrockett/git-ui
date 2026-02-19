import type * as monacoTypes from "monaco-editor";
import {
  getServerIdForLanguage,
  toLspPosition,
  toMonacoRange,
} from "./lspClient";

const registeredLanguages = new Set<string>();

function filePathToUri(filePath: string): string {
  return `file://${filePath}`;
}

export function registerLspProviders(m: typeof monacoTypes, language: string) {
  const serverId = getServerIdForLanguage(language);
  if (!serverId) return;
  if (registeredLanguages.has(language)) return;
  registeredLanguages.add(language);

  // Completion provider
  m.languages.registerCompletionItemProvider(language, {
    triggerCharacters: [".", ":", '"', "/"],
    provideCompletionItems: async (model, position) => {
      try {
        const result = await window.lsp.request(serverId, "textDocument/completion", {
          textDocument: { uri: filePathToUri(model.uri.path) },
          position: toLspPosition(position.lineNumber, position.column),
        });

        if (!result) return { suggestions: [] };

        const items = Array.isArray(result) ? result : result.items || [];
        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endLineNumber: position.lineNumber,
          endColumn: word.endColumn,
        };

        const suggestions = items.map((item: any) => ({
          label: item.label,
          kind: mapCompletionKind(m, item.kind),
          detail: item.detail,
          documentation: item.documentation?.value || item.documentation,
          insertText: item.insertText || item.label,
          insertTextRules: item.insertTextFormat === 2
            ? m.languages.CompletionItemInsertTextRule.InsertAsSnippet
            : undefined,
          range,
        }));

        return { suggestions };
      } catch {
        return { suggestions: [] };
      }
    },
  });

  // Hover provider
  m.languages.registerHoverProvider(language, {
    provideHover: async (model, position) => {
      try {
        const result = await window.lsp.request(serverId, "textDocument/hover", {
          textDocument: { uri: filePathToUri(model.uri.path) },
          position: toLspPosition(position.lineNumber, position.column),
        });

        if (!result || !result.contents) return null;

        const contents: monacoTypes.IMarkdownString[] = [];
        if (typeof result.contents === "string") {
          contents.push({ value: result.contents });
        } else if (result.contents.kind === "markdown") {
          contents.push({ value: result.contents.value });
        } else if (result.contents.value) {
          contents.push({ value: `\`\`\`${result.contents.language || ""}\n${result.contents.value}\n\`\`\`` });
        } else if (Array.isArray(result.contents)) {
          for (const c of result.contents) {
            if (typeof c === "string") contents.push({ value: c });
            else if (c.value) contents.push({ value: `\`\`\`${c.language || ""}\n${c.value}\n\`\`\`` });
          }
        }

        return {
          contents,
          range: result.range ? toMonacoRange(result.range) : undefined,
        };
      } catch {
        return null;
      }
    },
  });

  // Definition provider (LSP-first, ripgrep fallback handled by existing provider)
  m.languages.registerDefinitionProvider(language, {
    provideDefinition: async (model, position) => {
      try {
        const result = await window.lsp.request(serverId, "textDocument/definition", {
          textDocument: { uri: filePathToUri(model.uri.path) },
          position: toLspPosition(position.lineNumber, position.column),
        });

        if (!result) return null;

        const locations = Array.isArray(result) ? result : [result];
        return locations.map((loc: any) => ({
          uri: m.Uri.parse(loc.uri || loc.targetUri),
          range: toMonacoRange(loc.range || loc.targetRange),
        }));
      } catch {
        return null;
      }
    },
  });

  // References provider
  m.languages.registerReferenceProvider(language, {
    provideReferences: async (model, position, context) => {
      try {
        const result = await window.lsp.request(serverId, "textDocument/references", {
          textDocument: { uri: filePathToUri(model.uri.path) },
          position: toLspPosition(position.lineNumber, position.column),
          context: { includeDeclaration: context.includeDeclaration },
        });

        if (!result) return [];

        return result.map((loc: any) => ({
          uri: m.Uri.parse(loc.uri),
          range: toMonacoRange(loc.range),
        }));
      } catch {
        return [];
      }
    },
  });

  // Rename provider
  m.languages.registerRenameProvider(language, {
    provideRenameEdits: async (model, position, newName) => {
      try {
        const result = await window.lsp.request(serverId, "textDocument/rename", {
          textDocument: { uri: filePathToUri(model.uri.path) },
          position: toLspPosition(position.lineNumber, position.column),
          newName,
        });

        if (!result || !result.changes) return { edits: [] };

        const edits: monacoTypes.languages.IWorkspaceTextEdit[] = [];
        for (const [uri, changes] of Object.entries(result.changes as Record<string, any[]>)) {
          for (const change of changes) {
            edits.push({
              resource: m.Uri.parse(uri),
              textEdit: {
                range: toMonacoRange(change.range),
                text: change.newText,
              },
              versionId: undefined,
            });
          }
        }
        return { edits };
      } catch {
        return { edits: [] };
      }
    },
  });

  // Code action provider
  m.languages.registerCodeActionProvider(language, {
    provideCodeActions: async (model, range) => {
      try {
        const result = await window.lsp.request(serverId, "textDocument/codeAction", {
          textDocument: { uri: filePathToUri(model.uri.path) },
          range: {
            start: toLspPosition(range.startLineNumber, range.startColumn),
            end: toLspPosition(range.endLineNumber, range.endColumn),
          },
          context: { diagnostics: [] },
        });

        if (!result) return { actions: [], dispose: () => {} };

        const actions = result.map((action: any) => ({
          title: action.title,
          kind: action.kind,
          diagnostics: [],
          edit: action.edit ? {
            edits: Object.entries(action.edit.changes || {}).flatMap(([uri, changes]: [string, any]) =>
              changes.map((c: any) => ({
                resource: m.Uri.parse(uri),
                textEdit: { range: toMonacoRange(c.range), text: c.newText },
                versionId: undefined,
              }))
            ),
          } : undefined,
        }));

        return { actions, dispose: () => {} };
      } catch {
        return { actions: [], dispose: () => {} };
      }
    },
  });
}

function mapCompletionKind(m: typeof monacoTypes, kind?: number): monacoTypes.languages.CompletionItemKind {
  if (!kind) return m.languages.CompletionItemKind.Text;
  const map: Record<number, monacoTypes.languages.CompletionItemKind> = {
    1: m.languages.CompletionItemKind.Text,
    2: m.languages.CompletionItemKind.Method,
    3: m.languages.CompletionItemKind.Function,
    4: m.languages.CompletionItemKind.Constructor,
    5: m.languages.CompletionItemKind.Field,
    6: m.languages.CompletionItemKind.Variable,
    7: m.languages.CompletionItemKind.Class,
    8: m.languages.CompletionItemKind.Interface,
    9: m.languages.CompletionItemKind.Module,
    10: m.languages.CompletionItemKind.Property,
    11: m.languages.CompletionItemKind.Unit,
    12: m.languages.CompletionItemKind.Value,
    13: m.languages.CompletionItemKind.Enum,
    14: m.languages.CompletionItemKind.Keyword,
    15: m.languages.CompletionItemKind.Snippet,
    16: m.languages.CompletionItemKind.Color,
    17: m.languages.CompletionItemKind.File,
    18: m.languages.CompletionItemKind.Reference,
    19: m.languages.CompletionItemKind.Folder,
    20: m.languages.CompletionItemKind.EnumMember,
    21: m.languages.CompletionItemKind.Constant,
    22: m.languages.CompletionItemKind.Struct,
    23: m.languages.CompletionItemKind.Event,
    24: m.languages.CompletionItemKind.Operator,
    25: m.languages.CompletionItemKind.TypeParameter,
  };
  return map[kind] || m.languages.CompletionItemKind.Text;
}
