import { atom } from "jotai";
import { registerAllThemes, THEME_REGISTRY } from "../services/monaco/monacoSetup";
import * as monaco from "monaco-editor";

const DEFAULT_THEME = "bolt-dark";

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    parseInt(h.substring(0, 2), 16),
    parseInt(h.substring(2, 4), 16),
    parseInt(h.substring(4, 6), 16),
  ];
}

function lighten(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (c: number) => Math.min(255, Math.round(c + (255 - c) * amount));
  return `#${f(r).toString(16).padStart(2, "0")}${f(g).toString(16).padStart(2, "0")}${f(b).toString(16).padStart(2, "0")}`;
}

export function darken(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (c: number) => Math.max(0, Math.round(c * (1 - amount)));
  return `#${f(r).toString(16).padStart(2, "0")}${f(g).toString(16).padStart(2, "0")}${f(b).toString(16).padStart(2, "0")}`;
}

function withAlpha(hex: string, alpha: number): string {
  const a = Math.round(alpha * 255).toString(16).padStart(2, "0");
  return `${hex.replace("#", "").substring(0, 6)}${a}`;
}

// Rec. 601 is enough to answer "is this a dark theme"; nothing here needs better.
function isDark(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  return (r * 299 + g * 587 + b * 114) / 1000 < 128;
}

function ensureHash(c: string): string {
  return c.startsWith("#") ? c : `#${c}`;
}

function applyThemeCssVars(themeKey: string) {
  const entry = THEME_REGISTRY[themeKey];
  if (!entry) return;

  const { colors = {}, rules = [] } = entry.data as any;
  const bg = colors["editor.background"] || "#0c0c0f";
  const fg = colors["editor.foreground"] || "#e4e4e7";
  const selection = colors["editor.selectionBackground"] || "#164e63";
  const lineHighlight = colors["editor.lineHighlightBackground"] || lighten(bg, 0.05);
  const widgetBg = colors["editorWidget.background"] || lighten(bg, 0.04);
  const widgetBorder = colors["editorWidget.border"] || lighten(bg, 0.15);
  const inputBg = colors["input.background"] || lighten(bg, 0.08);
  const cursor = colors["editorCursor.foreground"] || "#00ffff";

  // Token colors for accent
  const tokenMap: Record<string, string> = {};
  for (const rule of rules) {
    if (rule.foreground && rule.token) {
      tokenMap[rule.token] = ensureHash(rule.foreground);
    }
  }
  const accent = cursor;
  const accentMuted = tokenMap["keyword"] || tokenMap["keyword.control"] || lighten(accent, 0.2);

  const added = colors["editorGutter.addedBackground"] || "#16a34a";
  const modified = colors["editorGutter.modifiedBackground"] || "#3b82f6";
  const deleted = colors["editorGutter.deletedBackground"] || "#ef4444";

  const vars: Record<string, string> = {
    "--theme-bg": bg,
    "--theme-bg-lighter": lighten(bg, 0.04),
    "--theme-bg-surface": lighten(bg, 0.06),
    "--theme-bg-hover": lighten(bg, 0.1),
    "--theme-bg-input": inputBg,
    "--theme-bg-widget": widgetBg,
    "--theme-border": widgetBorder,
    "--theme-border-subtle": lighten(bg, 0.1),
    "--theme-fg": fg,
    "--theme-fg-muted": lighten(bg, 0.45),
    "--theme-fg-faint": lighten(bg, 0.3),
    "--theme-accent": accent,
    "--theme-accent-muted": accentMuted,
    "--theme-selection": selection,
    "--theme-line-highlight": lineHighlight,
    "--theme-scrollbar-thumb": lighten(bg, 0.12),
    "--theme-scrollbar-hover": lighten(bg, 0.2),
    "--theme-gutter-added": added,
    "--theme-gutter-modified": modified,
    "--theme-gutter-deleted": deleted,
    "--theme-success": ensureHash(colors["editorGutter.addedBackground"] || tokenMap["string"] || added),
    "--theme-warning": ensureHash(colors["editorWarning.foreground"] || tokenMap["number"] || "#d19a66"),
    "--theme-error": ensureHash(colors["editorError.foreground"] || deleted),
    "--theme-info": ensureHash(colors["editorInfo.foreground"] || modified),
    // Role colour is oklch(--role-l --role-c <fixed hue>). Flipping these two is the
    // whole of light-theme support for the canvas.
    "--role-l": isDark(bg) ? "0.8" : "0.46",
    "--role-c": isDark(bg) ? "0.12" : "0.15",
  };

  const root = document.documentElement;
  for (const [key, value] of Object.entries(vars)) {
    root.style.setProperty(key, value);
  }
}

const themeBaseAtom = atom<string>(DEFAULT_THEME);

export const loadThemeAtom = atom(null, async (_get, set) => {
  registerAllThemes();
  const stored = await window.store.read("theme.json");
  const name = stored?.theme && THEME_REGISTRY[stored.theme] ? stored.theme : DEFAULT_THEME;
  set(themeBaseAtom, name);
  monaco.editor.setTheme(name);
  applyThemeCssVars(name);
});

export const themeAtom = atom(
  (get) => get(themeBaseAtom),
  async (_get, set, next: string) => {
    set(themeBaseAtom, next);
    monaco.editor.setTheme(next);
    applyThemeCssVars(next);
    await window.store.write("theme.json", { theme: next });
  }
);

export const isDarkThemeAtom = atom((get) => THEME_REGISTRY[get(themeAtom)]?.data.base !== "vs");
