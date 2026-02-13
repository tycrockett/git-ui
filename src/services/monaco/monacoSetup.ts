import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import type { editor } from "monaco-editor";
import { gitUiDarkTheme } from "./monacoTheme";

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

loader.config({ monaco });

export const THEME_REGISTRY: Record<string, { label: string; data: editor.IStandaloneThemeData }> = {
  "git-ui-dark": { label: "Git UI Dark", data: gitUiDarkTheme },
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
};

let registered = false;

export function registerAllThemes() {
  if (registered) return;
  registered = true;
  for (const [key, { data }] of Object.entries(THEME_REGISTRY)) {
    monaco.editor.defineTheme(key, data);
  }
}

// Register git-ui-dark eagerly so it exists before any editor mounts,
// preventing a white flash from the default light theme.
monaco.editor.defineTheme("git-ui-dark", gitUiDarkTheme);

export function registerTheme(_monacoInstance: typeof monaco) {
  registerAllThemes();
}
