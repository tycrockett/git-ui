import type * as monacoTypes from "monaco-editor";
import { getDefaultStore } from "jotai";
import { snippetsAtom } from "./snippetStore";

const registeredLanguages = new Set<string>();

export function registerSnippetProviders(m: typeof monacoTypes) {
  // Register for all known languages
  const languages = [
    "typescript", "javascript", "python", "go", "rust", "c", "cpp",
    "java", "ruby", "json", "html", "css", "scss", "less", "markdown",
    "yaml", "shell", "sql", "graphql", "xml", "dart",
  ];

  for (const lang of languages) {
    if (registeredLanguages.has(lang)) continue;
    registeredLanguages.add(lang);

    m.languages.registerCompletionItemProvider(lang, {
      provideCompletionItems: (model, position) => {
        const store = getDefaultStore();
        const snippets = store.get(snippetsAtom);
        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endLineNumber: position.lineNumber,
          endColumn: word.endColumn,
        };

        const suggestions: monacoTypes.languages.CompletionItem[] = [];

        for (const [name, snippet] of Object.entries(snippets)) {
          // Check scope if specified
          if (snippet.scope) {
            const scopes = snippet.scope.split(",").map((s) => s.trim());
            if (!scopes.includes(lang)) continue;
          }

          const body = Array.isArray(snippet.body) ? snippet.body.join("\n") : snippet.body;

          suggestions.push({
            label: snippet.prefix,
            kind: m.languages.CompletionItemKind.Snippet,
            documentation: snippet.description || name,
            insertText: body,
            insertTextRules: m.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          });
        }

        return { suggestions };
      },
    });
  }
}
