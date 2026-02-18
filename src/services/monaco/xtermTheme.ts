import { THEME_REGISTRY } from "./monacoSetup";
import type { ITheme } from "@xterm/xterm";

export function ensureHash(c: string): string {
  return c.startsWith("#") ? c : `#${c}`;
}

export function monacoToXtermTheme(themeKey: string): ITheme {
  const entry = THEME_REGISTRY[themeKey];
  if (!entry) return {};

  const { colors = {}, rules = [] } = entry.data as any;
  const bg = colors["editor.background"] || "#1a1b2e";
  const fg = colors["editor.foreground"] || "#a9b1d6";
  const cursor = colors["editorCursor.foreground"] || fg;
  const selection = colors["editor.selectionBackground"] || "#33467c";

  // Build a map from token scope to foreground color
  const tokenMap: Record<string, string> = {};
  for (const rule of rules) {
    if (rule.foreground && rule.token) {
      tokenMap[rule.token] = ensureHash(rule.foreground);
    }
  }

  const red = tokenMap["invalid"] || tokenMap["invalid.illegal"] || "#f7768e";
  const green = tokenMap["string"] || tokenMap["string.quoted"] || "#9ece6a";
  const yellow = tokenMap["constant.numeric"] || tokenMap["number"] || "#e0af68";
  const blue = tokenMap["entity.name.function"] || tokenMap["support.function"] || tokenMap["keyword"] || "#7aa2f7";
  const magenta = tokenMap["constant.language"] || tokenMap["type"] || tokenMap["storage.type"] || "#bb9af7";
  const cyan = tokenMap["entity.name.tag"] || tokenMap["keyword.control"] || tokenMap["keyword"] || "#7dcfff";

  return {
    background: bg,
    foreground: fg,
    cursor,
    selectionBackground: selection,
    black: bg,
    red,
    green,
    yellow,
    blue,
    magenta,
    cyan,
    white: fg,
    brightBlack: tokenMap["comment"] || "#6b7280",
    brightRed: red,
    brightGreen: green,
    brightYellow: yellow,
    brightBlue: blue,
    brightMagenta: magenta,
    brightCyan: cyan,
    brightWhite: fg,
  };
}
