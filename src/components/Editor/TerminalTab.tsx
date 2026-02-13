import { useEffect, useRef } from "react";
import { useAtom } from "jotai";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { themeAtom } from "../../stores/themeStore";
import { THEME_REGISTRY } from "../../services/monaco/monacoSetup";
import type { ITheme } from "@xterm/xterm";

function ensureHash(c: string): string {
  return c.startsWith("#") ? c : `#${c}`;
}

function monacoToXtermTheme(themeKey: string): ITheme {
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

interface TerminalTabProps {
  sessionId: string;
  visible: boolean;
  onExit?: () => void;
}

export function TerminalTab({ sessionId, visible, onExit }: TerminalTabProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const attachedRef = useRef(false);
  const [theme] = useAtom(themeAtom);

  // Update terminal theme when editor theme changes
  useEffect(() => {
    if (!termRef.current) return;
    termRef.current.options.theme = monacoToXtermTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (!containerRef.current || attachedRef.current) return;
    attachedRef.current = true;

    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: "block",
      fontSize: 12,
      fontFamily: "'Share Tech Mono', monospace",
      theme: monacoToXtermTheme(theme),
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(new WebLinksAddon());

    term.open(containerRef.current);
    fitAddon.fit();
    term.focus();

    termRef.current = term;
    fitAddonRef.current = fitAddon;

    // Send keystrokes to PTY
    term.onData((data) => {
      window.pty.write(sessionId, data);
    });

    // Receive PTY output
    const unsubData = window.pty.onData(({ sessionId: sid, data }) => {
      if (sid === sessionId) {
        term.write(data);
      }
    });

    // Handle PTY exit — close the tab
    const unsubExit = window.pty.onExit(({ sessionId: sid }) => {
      if (sid === sessionId) {
        onExit?.();
      }
    });

    // ResizeObserver for auto-fit
    const resizeObserver = new ResizeObserver(() => {
      if (fitAddonRef.current && containerRef.current) {
        try {
          fitAddonRef.current.fit();
          const dims = fitAddonRef.current.proposeDimensions();
          if (dims) {
            window.pty.resize(sessionId, dims.cols, dims.rows);
          }
        } catch {
          // ignore resize errors during teardown
        }
      }
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      unsubData();
      unsubExit();
      term.dispose();
      termRef.current = null;
      fitAddonRef.current = null;
      attachedRef.current = false;
    };
  }, [sessionId]);

  // Re-fit when visibility changes
  useEffect(() => {
    if (visible && fitAddonRef.current) {
      // Small delay to let the layout settle
      const timer = setTimeout(() => {
        try {
          fitAddonRef.current?.fit();
          termRef.current?.focus();
          const dims = fitAddonRef.current?.proposeDimensions();
          if (dims) {
            window.pty.resize(sessionId, dims.cols, dims.rows);
          }
        } catch {
          // ignore
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [visible, sessionId]);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0"
      style={{
        display: visible ? "block" : "none",
        backgroundColor: THEME_REGISTRY[theme]?.data?.colors?.["editor.background"] || "#1a1b2e",
        padding: "4px",
      }}
    />
  );
}
