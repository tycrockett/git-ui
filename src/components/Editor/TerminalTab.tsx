import { useEffect, useRef } from "react";
import { getDefaultStore, useAtom, useSetAtom } from "jotai";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { themeAtom } from "../../stores/themeStore";
import { focusedTerminalAtom } from "../../stores/editorStore";
import { boltComposeTargetAtom, boltPaletteAtom } from "../../stores/fleetStore";
import { THEME_REGISTRY } from "../../services/monaco/monacoSetup";
import { monacoToXtermTheme } from "../../services/monaco/xtermTheme";
import { registerTerminal, unregisterTerminal, getTerminal, pendingScrollback, replayOnMount } from "../../services/terminalBuffer";
import { attachClipboardKeys } from "../../services/terminalClipboard";
import { createTerminalLinkProvider } from "../../services/terminalLinkProvider";
import { prUrlIn } from "../../services/git/prStatus";
import { prRefreshTriggerAtom } from "../../stores/gitStatusTriggerStore";
import { TerminalPromptCard } from "./TerminalPromptCard";

// --- Global terminal instance cache ---
// Keeps xterm Terminal instances alive across component remounts (e.g. workspace switches)
// so the terminal buffer, scrollback, and PTY data listener are preserved.

type CachedTerminal = {
  term: Terminal;
  fitAddon: FitAddon;
  cleanup: () => void;
};

const terminalInstances = new Map<string, CachedTerminal>();

// One pty:data listener for the whole app. Every cached terminal used to register
// its own, so each chunk of any session ran N callbacks, N-1 of them no-ops.
// `gh pr create` only changes GitHub, so the printed link is the one local sign a PR now exists.
const lastPrUrl = new Map<string, string>();

window.pty.onData(({ sessionId, data }) => {
  getTerminal(sessionId)?.write(data);
  const url = prUrlIn(data);
  if (url && lastPrUrl.get(sessionId) !== url) {
    lastPrUrl.set(sessionId, url);
    getDefaultStore().set(prRefreshTriggerAtom, (n) => n + 1);
  }
});

// Component-level exit callbacks, kept in sync via a ref
const exitCallbacks = new Map<string, () => void>();

// --- Respawn support (sleep/wake) ---
const pendingRespawn = new Set<string>();
const terminalCwds = new Map<string, string>();

// Same-size resize sends no SIGWINCH, so a replayed TUI never repaints unless the size really changes.
const redrawOnShow = new Set<string>();

// WebGL terminals share one glyph atlas, so clearing it for one blanks every other terminal until each rebuilds too.
function clearAllTextureAtlases() {
  for (const { term } of terminalInstances.values()) {
    term.clearTextureAtlas();
    term.refresh(0, term.rows - 1);
  }
}

/**
 * Refresh or respawn terminal PTYs after waking from sleep.
 * With the daemon, PTYs should almost always survive. We ping to confirm,
 * refresh the canvas (GPU context may be lost after sleep), and only
 * fall back to respawn if the daemon itself crashed.
 */
export function respawnAllTerminals() {
  const checks = [...terminalInstances.entries()].map(([sessionId, cached]) =>
    window.pty.ping(sessionId).then(({ alive }) => {
      if (alive) {
        requestAnimationFrame(() => cached.fitAddon.fit());
      } else {
        // PTY not found (daemon crashed or session died) — respawn fresh
        pendingRespawn.add(sessionId);
        const cwd = terminalCwds.get(sessionId) || "";
        const dims = cached.fitAddon.proposeDimensions();
        return window.pty
          .respawn(sessionId, cwd, dims?.cols, dims?.rows)
          .then(() => {
            cached.term.write("\r\n\x1b[33m[Session restored]\x1b[0m\r\n");
            requestAnimationFrame(() => cached.fitAddon.fit());
            setTimeout(() => pendingRespawn.delete(sessionId), 3000);
          })
          .catch(() => {
            pendingRespawn.delete(sessionId);
          });
      }
    })
  );
  Promise.allSettled(checks).then(() => requestAnimationFrame(clearAllTextureAtlases));
  // Safety net: clear all flags after 10s
  setTimeout(() => pendingRespawn.clear(), 10000);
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
  redrawOnShow.delete(sessionId);
  unregisterTerminal(sessionId);
}

// ---

interface TerminalTabProps {
  sessionId: string;
  visible: boolean;
  groupActive: boolean;
  cwd?: string;
  onExit?: () => void;
}

export function TerminalTab({ sessionId, visible, groupActive, cwd, onExit }: TerminalTabProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const [theme] = useAtom(themeAtom);
  const setFocusedTerminal = useSetAtom(focusedTerminalAtom);
  const setBoltTarget = useSetAtom(boltComposeTargetAtom);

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

      // Re-fit and refresh canvas after layout settles
      requestAnimationFrame(() => {
        try {
          fitAddon.fit();
          clearAllTextureAtlases();
          if (groupActive && !getDefaultStore().get(boltPaletteAtom)) term.focus();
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
      term.registerLinkProvider(createTerminalLinkProvider(term, cwd || ""));

      term.open(containerRef.current);
      // ponytail: Chromium caps live WebGL contexts near 16 and terminalInstances caches up to MAX_SESSIONS (64); past the cap the oldest lose their context and onContextLoss drops them back to the DOM renderer.
      try {
        const webgl = new WebglAddon();
        webgl.onContextLoss(() => webgl.dispose());
        term.loadAddon(webgl);
      } catch {
        // No GL context available — xterm stays on the DOM renderer.
      }
      fitAddon.fit();
      if (groupActive && !getDefaultStore().get(boltPaletteAtom)) term.focus();

      termRef.current = term;
      fitAddonRef.current = fitAddon;

      registerTerminal(sessionId, term);

      // Restore scrollback from a previous session or daemon replay
      const savedScrollback = pendingScrollback.get(sessionId);
      if (savedScrollback) {
        pendingScrollback.delete(sessionId);
        term.write(savedScrollback);
        term.write("\r\n\x1b[2m[Reconnected]\x1b[0m\r\n");
        redrawOnShow.add(sessionId);
      }

      attachClipboardKeys(term, (text) => window.pty.write(sessionId, text));

      // Send keystrokes to PTY
      term.onData((data) => {
        window.pty.write(sessionId, data);
      });

      // The replay already holds whatever onData wrote before attach answered, so reset first.
      if (replayOnMount.delete(sessionId)) {
        window.pty
          .attach(sessionId)
          .then(({ replay }) => {
            term.reset();
            term.write(replay);
          })
          .catch(() => {});
      }

      // Handle PTY exit (global — cleans up cache entry, or ignores stale exits after sleep respawn)
      const unsubExit = window.pty.onExit(({ sessionId: sid }) => {
        if (sid === sessionId) {
          if (pendingRespawn.has(sessionId)) {
            // Stale exit from a PTY that died during sleep — already respawned proactively
            return;
          }
          // Normal exit (user typed `exit`, etc.)
          const cb = exitCallbacks.get(sessionId);
          disposeTerminalInstance(sessionId);
          cb?.();
        }
      });

      // Store in cache
      terminalInstances.set(sessionId, {
        term,
        fitAddon,
        cleanup: () => {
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
          clearAllTextureAtlases();
          if (groupActive && !getDefaultStore().get(boltPaletteAtom)) termRef.current?.focus();
          const dims = fitAddonRef.current?.proposeDimensions();
          if (dims && redrawOnShow.delete(sessionId)) {
            window.pty.resize(sessionId, dims.cols - 1, dims.rows);
            setTimeout(() => window.pty.resize(sessionId, dims.cols, dims.rows), 100);
          } else if (dims) {
            window.pty.resize(sessionId, dims.cols, dims.rows);
          }
        } catch {
          // ignore
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [visible, groupActive, sessionId]);

  // The flow tab reads this to know which Claude session the user is working in.
  useEffect(() => {
    if (visible && groupActive) setFocusedTerminal(sessionId);
  }, [visible, groupActive, sessionId, setFocusedTerminal]);

  // FitAddon sizes rows from its parent's computed (border-box) height and only subtracts xterm's own padding,
  // so the inset lives on this wrapper; padding on the xterm parent would size past the box and clip the last row.
  return (
    <div
      onContextMenu={() => setBoltTarget(sessionId)}
      className="absolute inset-0"
      style={{
        display: visible ? "block" : "none",
        backgroundColor: THEME_REGISTRY[theme]?.data?.colors?.["editor.background"] || "#1a1b2e",
      }}
    >
      <div ref={containerRef} className="absolute inset-2" />
      <TerminalPromptCard sessionId={sessionId} />
    </div>
  );
}
