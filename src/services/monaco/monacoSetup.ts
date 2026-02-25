import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import type { editor } from "monaco-editor";
import { getDefaultStore } from "jotai";
import { groveDarkTheme } from "./monacoTheme";
import { buildDefinitionMatchers, type DefinitionMatcher } from "./definitionPatterns";
import { openFileAtLineAtom, activeGroupAtom, definitionLoadingAtom } from "../../stores/editorStore";
import { settingsAtom } from "../../stores/directoryStore";
import { emmetHTML, emmetCSS } from "emmet-monaco-es";

import dracula from "./themes/Dracula.json";
import monokai from "./themes/Monokai.json";
import nightOwl from "./themes/Night Owl.json";
import githubDark from "./themes/GitHub Dark.json";
import solarizedDark from "./themes/Solarized-dark.json";
import nord from "./themes/Nord.json";
import oceanicNext from "./themes/Oceanic Next.json";
import tomorrowNight from "./themes/Tomorrow-Night.json";
import cobalt2 from "./themes/Cobalt2.json";
import monokaiBright from "./themes/Monokai Bright.json";
import atomOneDark from "./themes/Atom One Dark.json";

loader.config({ monaco });

export const THEME_REGISTRY: Record<string, { label: string; data: editor.IStandaloneThemeData }> = {
  "grove-dark": { label: "Grove Dark", data: groveDarkTheme },
  dracula: { label: "Dracula", data: dracula as unknown as editor.IStandaloneThemeData },
  monokai: { label: "Monokai", data: monokai as unknown as editor.IStandaloneThemeData },
  "night-owl": { label: "Night Owl", data: nightOwl as unknown as editor.IStandaloneThemeData },
  "github-dark": { label: "GitHub Dark", data: githubDark as unknown as editor.IStandaloneThemeData },
  "solarized-dark": { label: "Solarized Dark", data: solarizedDark as unknown as editor.IStandaloneThemeData },
  nord: { label: "Nord", data: nord as unknown as editor.IStandaloneThemeData },
  "oceanic-next": { label: "Oceanic Next", data: oceanicNext as unknown as editor.IStandaloneThemeData },
  "tomorrow-night": { label: "Tomorrow Night", data: tomorrowNight as unknown as editor.IStandaloneThemeData },
  cobalt2: { label: "Cobalt2", data: cobalt2 as unknown as editor.IStandaloneThemeData },
  "monokai-bright": { label: "Monokai Bright", data: monokaiBright as unknown as editor.IStandaloneThemeData },
  "atom-one-dark": { label: "Atom One Dark", data: atomOneDark as unknown as editor.IStandaloneThemeData },
};

let registered = false;

// Register a "diff" language for unified diff syntax highlighting
monaco.languages.register({ id: "diff" });
monaco.languages.setMonarchTokensProvider("diff", {
  tokenizer: {
    root: [
      [/^diff --git.*$/, "keyword"],
      [/^index .*$/, "comment"],
      [/^---.*$/, "type.identifier"],
      [/^\+\+\+.*$/, "type.identifier"],
      [/^@@.*@@.*$/, "tag"],
      [/^\+.*$/, "string"],
      [/^-.*$/, "invalid"],
      [/^━.*$/, "keyword"],
    ],
  },
});

// --- Go-to-Definition provider (Cmd+Click) ---
// Registered via the actual Monaco instance from the editor's onMount callback
// to guarantee we use the same instance the editor runs on.

const DEFINITION_LANGUAGES = [
  "typescript", "javascript", "python", "go", "rust", "c", "cpp",
  "java", "ruby", "json", "html", "css", "scss", "less", "markdown",
  "yaml", "shell", "sql", "graphql", "xml", "dart", "ini", "plaintext",
  "dockerfile", "makefile",
];

let definitionProviderRegistered = false;

export function registerDefinitionProvider(m: typeof monaco) {
  if (definitionProviderRegistered) return;
  definitionProviderRegistered = true;

  // Register an editor opener so Monaco can delegate cross-file navigation
  // to our tab system instead of failing silently.
  try {
    m.editor.registerEditorOpener({
      openCodeEditor(_source, resource, selectionOrPosition) {
        const filePath = resource.path;
        if (!filePath) return false;

        let line = 1;
        let column = 1;
        if (selectionOrPosition) {
          if ("lineNumber" in selectionOrPosition) {
            line = selectionOrPosition.lineNumber;
            column = (selectionOrPosition as any).column ?? 1;
          } else if ("startLineNumber" in selectionOrPosition) {
            line = selectionOrPosition.startLineNumber;
            column = selectionOrPosition.startColumn;
          }
        }

        getDefaultStore().set(openFileAtLineAtom, { filePath, line, column });
        return true;
      },
    });
  } catch {
    // Older Monaco versions may not have registerEditorOpener
  }

  const provider: monaco.languages.DefinitionProvider = {
    provideDefinition: async (model, position) => {
      const word = model.getWordAtPosition(position);
      if (!word || word.word.length < 2) return null;

      const symbol = word.word;
      const language = model.getLanguageId();
      const store = getDefaultStore();
      const settings = store.get(settingsAtom);
      const cwd = settings.directory;
      if (!cwd) return null;

      // 1. Literal word search via rg (returns all lines containing the symbol)
      const group = store.get(activeGroupAtom);
      const currentFilePath = group?.tabs[group.activeIndex]?.filePath || "";
      store.set(definitionLoadingAtom, {
        filePath: currentFilePath,
        line: position.lineNumber,
        column: word.startColumn,
      });
      let response: any;
      try {
        response = await window.search.definition({ symbol, cwd });
      } catch {
        store.set(definitionLoadingAtom, null);
        return null;
      }
      store.set(definitionLoadingAtom, null);

      const hits = Array.isArray(response) ? response : response?.results ?? [];
      if (hits.length === 0) return null;

      // 2. Score each hit by the highest-priority definition pattern it matches.
      //    Higher priority = more confidence it's the real definition.
      const matchers = buildDefinitionMatchers(symbol, language);
      const scored = hits
        .map((h: any) => {
          let best = -1;
          for (const m of matchers) {
            if (m.priority > best && m.re.test(h.text)) best = m.priority;
          }
          return { ...h, score: best };
        })
        .filter((h: any) => h.score >= 0);

      if (scored.length === 0) return null;

      // 3. Route same-file vs cross-file
      const currentLine = position.lineNumber;

      // Exclude the exact line the cursor is on (clicking a definition
      // shouldn't "navigate" to itself, which looks like nothing happened).
      const candidates = scored.filter(
        (r: any) => !(r.filePath === currentFilePath && r.line === currentLine)
      );
      if (candidates.length === 0) return null;

      // Sort by score descending, then prefer same-file within equal scores
      candidates.sort((a: any, b: any) => {
        if (b.score !== a.score) return b.score - a.score;
        const aLocal = a.filePath === currentFilePath ? 1 : 0;
        const bLocal = b.filePath === currentFilePath ? 1 : 0;
        return bLocal - aLocal;
      });

      const best = candidates[0];

      // Return a Location — Monaco shows an underline on Cmd+hover and
      // navigates only on Cmd+click.  Cross-file navigation is handled
      // by the registerEditorOpener above.
      return {
        uri: m.Uri.file(best.filePath),
        range: new m.Range(best.line, best.column, best.line, best.column + symbol.length),
      };
    },
  };

  for (const lang of DEFINITION_LANGUAGES) {
    m.languages.registerDefinitionProvider(lang, provider);
  }
}

let emmetRegistered = false;

export function registerEmmet(m: typeof monaco) {
  if (emmetRegistered) return;
  emmetRegistered = true;
  emmetHTML(m, ["html", "javascript", "javascriptreact", "typescript", "typescriptreact"]);
  emmetCSS(m, ["css", "scss", "less"]);
}

export function registerAllThemes() {
  if (registered) return;
  registered = true;
  for (const [key, { data }] of Object.entries(THEME_REGISTRY)) {
    monaco.editor.defineTheme(key, data);
  }
}

// Register grove-dark eagerly so it exists before any editor mounts,
// preventing a white flash from the default light theme.
monaco.editor.defineTheme("grove-dark", groveDarkTheme);

export function registerTheme(_monacoInstance: typeof monaco) {
  registerAllThemes();
}
