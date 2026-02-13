import type { editor } from "monaco-editor";

export const gitUiDarkTheme: editor.IStandaloneThemeData = {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "comment", foreground: "6b7280" },
    { token: "keyword", foreground: "67e8f9" },
    { token: "string", foreground: "86efac" },
    { token: "number", foreground: "fbbf24" },
    { token: "type", foreground: "a78bfa" },
  ],
  colors: {
    "editor.background": "#0c0c0f",
    "editor.foreground": "#e4e4e7",
    "editorCursor.foreground": "#00ffff",
    "editor.selectionBackground": "#164e63",
    "editor.lineHighlightBackground": "#18181b",
    "editorLineNumber.foreground": "#52525b",
    "editorLineNumber.activeForeground": "#a1a1aa",
    "editor.selectionHighlightBackground": "#164e6344",
    "editorWidget.background": "#18181b",
    "editorWidget.border": "#3f3f46",
    "input.background": "#27272a",
    "input.foreground": "#e4e4e7",
    "diffEditor.insertedTextBackground": "#16a34a22",
    "diffEditor.removedTextBackground": "#dc262622",
    "diffEditor.insertedLineBackground": "#16a34a15",
    "diffEditor.removedLineBackground": "#dc262615",
    "scrollbarSlider.background": "#3f3f4666",
    "scrollbarSlider.hoverBackground": "#3f3f4699",
    "scrollbarSlider.activeBackground": "#3f3f46cc",
  },
};
