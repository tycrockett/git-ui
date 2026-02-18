import { useEffect, useRef } from "react";
import { useAtom } from "jotai";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { themeAtom } from "../../stores/themeStore";
import { THEME_REGISTRY } from "../../services/monaco/monacoSetup";
import { monacoToXtermTheme } from "../../services/monaco/xtermTheme";

// --- Global terminal instance cache ---
// Keeps xterm Terminal instances alive across component remounts (e.g. workspace switches)
// so the terminal buffer, scrollback, and PTY data listener are preserved.

type CachedTerminal = {
  term: Terminal;
  fitAddon: FitAddon;
  cleanup: () => void;
};

const terminalInstances = new Map<string, CachedTerminal>();

// Component-level exit callbacks, kept in sync via a ref
const exitCallbacks = new Map<string, () => void>();

// --- Respawn support (sleep/wake) ---
const pendingRespawn = new Set<string>();
const terminalCwds = new Map<string, string>();

/** Mark all live terminal sessions for respawn (called on OS resume). */
export function markAllForRespawn() {
  for (const sessionId of terminalInstances.keys()) {
    pendingRespawn.add(sessionId);
  }
  // Auto-clear after 5s in case some exits never fire
  setTimeout(() => pendingRespawn.clear(), 5000);
}

/** Dispose a cached terminal instance (called on PTY exit or explicit tab close). */
export function disposeTerminalInstance(sessionId: string) {
  const cached = terminalInstances.get(sessionId);
  if (cached) {
    cached.cleanup();
    terminalInstances.delete(sessionId);
  }
  exitCallbacks.delete(sessionId);
  terminalCwds.delete(sessionId);
}

// ---

interface TerminalTabProps {
  sessionId: string;
  visible: boolean;
  cwd?: string;
  onExit?: () => void;
}

export function TerminalTab({ sessionId, visible, cwd, onExit }: TerminalTabProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const [theme] = useAtom(themeAtom);

  // Keep exit callback current without re-running effects
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;

  // Register the component-level exit callback so the global PTY-exit handler can call it
  useEffect(() => {
    exitCallbacks.set(sessionId, () => onExitRef.current?.());
    return () => { exitCallbacks.delete(sessionId); };
  }, [sessionId]);

  // Track cwd for respawn
  useEffect(() => {
    if (cwd) terminalCwds.set(sessionId, cwd);
  }, [sessionId, cwd]);

  // Update terminal theme when editor theme changes
  useEffect(() => {
    if (!termRef.current) return;
    termRef.current.options.theme = monacoToXtermTheme(theme);
  }, [theme]);

  // Create or re-attach terminal instance
  useEffect(() => {
    if (!containerRef.current) return;

    const cached = terminalInstances.get(sessionId);

    if (cached) {
      // Re-attach existing terminal to the new container element
      const { term, fitAddon } = cached;
      if (term.element) {
        containerRef.current.appendChild(term.element);
      }
      termRef.current = term;
      fitAddonRef.current = fitAddon;

      term.options.theme = monacoToXtermTheme(theme);

      // Re-fit after layout settles
      requestAnimationFrame(() => {
        try {
          fitAddon.fit();
          term.focus();
          const dims = fitAddon.proposeDimensions();
          if (dims) window.pty.resize(sessionId, dims.cols, dims.rows);
        } catch {
          // ignore fit errors during rapid switches
        }
      });
    } else {
      // First mount — create a brand new terminal
      const term = new Terminal({
        cursorBlink: true,
        cursorStyle: "block",
        fontSize: 12,
        fontFamily: "'JetBrains Mono', monospace",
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

      // Receive PTY output (global — stays alive while cached)
      const unsubData = window.pty.onData(({ sessionId: sid, data }) => {
        if (sid === sessionId) {
          term.write(data);
        }
      });

      // Handle PTY exit (global — cleans up cache entry, or respawns after sleep)
      const unsubExit = window.pty.onExit(({ sessionId: sid }) => {
        if (sid === sessionId) {
          if (pendingRespawn.has(sessionId)) {
            // Sleep/wake — respawn the PTY, keep xterm alive
            pendingRespawn.delete(sessionId);
            const respawnCwd = terminalCwds.get(sessionId) || "";
            const dims = fitAddon.proposeDimensions();
            window.pty
              .respawn(sessionId, respawnCwd, dims?.cols, dims?.rows)
              .then(() => {
                term.write("\r\n\x1b[33m[Session restored]\x1b[0m\r\n");
              })
              .catch(() => {
                // Respawn failed — fall back to normal close
                const cb = exitCallbacks.get(sessionId);
                disposeTerminalInstance(sessionId);
                cb?.();
              });
          } else {
            // Normal exit (user typed `exit`, etc.)
            const cb = exitCallbacks.get(sessionId);
            disposeTerminalInstance(sessionId);
            cb?.();
          }
        }
      });

      // Store in cache
      terminalInstances.set(sessionId, {
        term,
        fitAddon,
        cleanup: () => {
          unsubData();
          unsubExit();
          term.dispose();
        },
      });
    }

    // ResizeObserver for auto-fit (per-mount, cleaned up on unmount)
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
      // Don't dispose the terminal — leave it in the cache so it can be re-attached later.
      // The PTY data listener stays active so the buffer keeps accumulating output.
      termRef.current = null;
      fitAddonRef.current = null;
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
