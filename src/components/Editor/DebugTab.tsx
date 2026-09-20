import { useEffect, useRef, useState, useCallback } from "react";
import { useAtom } from "jotai";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { themeAtom } from "../../stores/themeStore";
import { settingsAtom } from "../../stores/directoryStore";
import { THEME_REGISTRY } from "../../services/monaco/monacoSetup";
import { monacoToXtermTheme } from "../../services/monaco/xtermTheme";
import { Play, Pause, Stop, ArrowClockwise, ArrowRight, ArrowDown, ArrowUp } from "@phosphor-icons/react";
import {
  debugStatusAtom,
  callStackAtom,
  variablesAtom,
  debugOutputAtom,
  startDebugSessionAtom,
  stopDebugSessionAtom,
  continueAtom,
  stepOverAtom,
  stepInAtom,
  stepOutAtom,
} from "../../stores/debugStore";
import { useDapEvents } from "../../hooks/useDapEvents";
import { attachClipboardKeys } from "../../services/terminalClipboard";

interface LaunchConfig {
  name: string;
  type: string;
  request: string;
  program?: string;
  args?: string[];
  runtimeArgs?: string[];
  runtimeExecutable?: string;
  cwd?: string;
  env?: Record<string, string>;
  [key: string]: any;
}

// --- Module-level cache so the terminal + PTY survive tab switches ---
type DebugCache = {
  term: Terminal;
  fitAddon: FitAddon;
  sessionId: string | null;
  dataUnsub: (() => void) | null;
  exitUnsub: (() => void) | null;
  running: boolean;
  // callback into React state — updated on each mount
  setIsRunning: ((v: boolean) => void) | null;
};

let debugCache: DebugCache | null = null;

function buildShellCommand(config: LaunchConfig, cwd: string): string {
  const sub = (s: string) => s.replace(/\$\{workspaceFolder\}/g, cwd);

  const program = config.program ? sub(config.program) : "";
  const args = (config.args || []).map(sub).join(" ");
  const runtimeArgs = (config.runtimeArgs || []).map(sub).join(" ");

  switch (config.type) {
    case "node":
    case "pwa-node":
      return ["node", runtimeArgs, program, args].filter(Boolean).join(" ");
    case "python":
    case "debugpy":
      return ["python3", program, args].filter(Boolean).join(" ");
    case "dart":
      return ["dart", "run", program, args].filter(Boolean).join(" ");
    case "go":
      return ["go", "run", program, args].filter(Boolean).join(" ");
    default: {
      const exe = config.runtimeExecutable ? sub(config.runtimeExecutable) : "";
      return [exe, program, args].filter(Boolean).join(" ");
    }
  }
}

export function DebugTab() {
  const [settings] = useAtom(settingsAtom);
  const [theme] = useAtom(themeAtom);
  const [debugStatus] = useAtom(debugStatusAtom);
  const [callStack] = useAtom(callStackAtom);
  const [variables] = useAtom(variablesAtom);
  const [debugOutput] = useAtom(debugOutputAtom);
  const [, startDebug] = useAtom(startDebugSessionAtom);
  const [, stopDebug] = useAtom(stopDebugSessionAtom);
  const [, doContinue] = useAtom(continueAtom);
  const [, doStepOver] = useAtom(stepOverAtom);
  const [, doStepIn] = useAtom(stepInAtom);
  const [, doStepOut] = useAtom(stepOutAtom);

  const [launchJsonPath, setLaunchJsonPath] = useState(".vscode/launch.json");
  const [configs, setConfigs] = useState<LaunchConfig[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [mode, setMode] = useState<"pty" | "dap">("pty");

  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);

  const cwd = settings.directory;

  useDapEvents();

  // --- Load launch.json ---
  useEffect(() => {
    const timer = setTimeout(async () => {
      if (!cwd || !launchJsonPath) {
        setConfigs([]);
        setLoadError("No workspace directory");
        return;
      }
      const fullPath = `${cwd}/${launchJsonPath}`;
      try {
        const raw = await window.file.read(fullPath);
        // Strip JSONC: comments (preserving strings), trailing commas, control chars
        const stripped = raw
          .replace(/"(?:[^"\\]|\\.)*"|\/\/.*$|\/\*[\s\S]*?\*\//gm, (m) => m[0] === '"' ? m : "")
          .replace(/,\s*([}\]])/g, "$1")
          .replace(/"(?:[^"\\]|\\.)*"/g, (m) => m.replace(/[\x00-\x1f\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`));
        const parsed = JSON.parse(stripped);
        const cfgs: LaunchConfig[] = parsed.configurations || [];
        if (cfgs.length === 0) {
          setLoadError("No configurations found in launch.json");
          setConfigs([]);
        } else {
          setConfigs(cfgs);
          setLoadError(null);
          setSelectedIndex(0);
        }
      } catch (err: any) {
        setConfigs([]);
        setLoadError(err?.message || "Failed to load launch.json");
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [launchJsonPath, cwd]);

  // --- Create or re-attach cached xterm ---
  useEffect(() => {
    if (!containerRef.current) return;

    if (debugCache) {
      // Re-attach existing terminal to the new container
      const { term, fitAddon } = debugCache;
      if (term.element) {
        containerRef.current.appendChild(term.element);
      }
      termRef.current = term;
      fitAddonRef.current = fitAddon;
      debugCache.setIsRunning = setIsRunning;

      // Sync React state with cache
      setIsRunning(debugCache.running);

      term.options.theme = monacoToXtermTheme(theme);
      requestAnimationFrame(() => {
        try {
          fitAddon.fit();
          term.refresh(0, term.rows - 1);
          const dims = fitAddon.proposeDimensions();
          if (dims && debugCache?.sessionId) {
            window.pty.resize(debugCache.sessionId, dims.cols, dims.rows);
          }
        } catch {}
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
      term.open(containerRef.current);
      try {
        const webgl = new WebglAddon();
        webgl.onContextLoss(() => webgl.dispose());
        term.loadAddon(webgl);
      } catch {
        // No GL context available — xterm stays on the DOM renderer.
      }
      fitAddon.fit();

      attachClipboardKeys(term, (text) => {
        if (debugCache?.sessionId) window.pty.write(debugCache.sessionId, text);
      });

      termRef.current = term;
      fitAddonRef.current = fitAddon;

      debugCache = {
        term,
        fitAddon,
        sessionId: null,
        dataUnsub: null,
        exitUnsub: null,
        running: false,
        setIsRunning,
      };

      term.onData((data) => {
        if (debugCache?.sessionId) {
          window.pty.write(debugCache.sessionId, data);
        }
      });
    }

    const resizeObserver = new ResizeObserver(() => {
      if (fitAddonRef.current && containerRef.current) {
        try {
          fitAddonRef.current.fit();
          const dims = fitAddonRef.current.proposeDimensions();
          if (dims && debugCache?.sessionId) {
            window.pty.resize(debugCache.sessionId, dims.cols, dims.rows);
          }
        } catch {}
      }
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      // Don't dispose — leave terminal and PTY alive in cache
      termRef.current = null;
      fitAddonRef.current = null;
      if (debugCache) debugCache.setIsRunning = null;
    };
  }, []);

  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = monacoToXtermTheme(theme);
    }
  }, [theme]);

  const killSession = useCallback(() => {
    if (!debugCache) return;
    if (debugCache.sessionId) {
      window.pty.kill(debugCache.sessionId);
      debugCache.sessionId = null;
    }
    debugCache.dataUnsub?.();
    debugCache.dataUnsub = null;
    debugCache.exitUnsub?.();
    debugCache.exitUnsub = null;
    debugCache.running = false;
    debugCache.term.write("\r\n\x1b[2m[Process killed]\x1b[0m\r\n");
    setIsRunning(false);
  }, []);

  const handleRun = useCallback(async () => {
    const config = configs[selectedIndex];
    if (!config || !cwd) return;

    if (mode === "dap") {
      const program = config.program?.replace(/\$\{workspaceFolder\}/g, cwd) || "";
      startDebug({ type: config.type, program, cwd });
      return;
    }

    // PTY mode
    killSession();
    termRef.current?.reset();

    const command = buildShellCommand(config, cwd);
    let configCwd = config.cwd
      ? config.cwd.replace(/\$\{workspaceFolder\}/g, cwd)
      : cwd;
    // Resolve relative cwd against workspace root
    if (configCwd && !configCwd.startsWith("/")) {
      configCwd = `${cwd}/${configCwd}`;
    }

    // Substitute ${workspaceFolder} in env values
    const env = config.env
      ? Object.fromEntries(
          Object.entries(config.env).map(([k, v]) => [k, v.replace(/\$\{workspaceFolder\}/g, cwd)])
        )
      : undefined;

    try {
      const { sessionId } = await window.pty.spawn(configCwd, undefined, undefined, env);
      if (debugCache) {
        debugCache.sessionId = sessionId;
        debugCache.running = true;
      }
      setIsRunning(true);

      const unsubData = window.pty.onData(({ sessionId: sid, data }) => {
        if (sid === sessionId) {
          debugCache?.term.write(data);
        }
      });
      if (debugCache) debugCache.dataUnsub = unsubData;

      const unsubExit = window.pty.onExit(({ sessionId: sid }) => {
        if (sid === sessionId && debugCache) {
          debugCache.sessionId = null;
          debugCache.dataUnsub?.();
          debugCache.dataUnsub = null;
          debugCache.exitUnsub?.();
          debugCache.exitUnsub = null;
          debugCache.running = false;
          debugCache.setIsRunning?.(false);
        }
      });
      if (debugCache) debugCache.exitUnsub = unsubExit;

      if (fitAddonRef.current) {
        fitAddonRef.current.fit();
        const dims = fitAddonRef.current.proposeDimensions();
        if (dims) {
          window.pty.resize(sessionId, dims.cols, dims.rows);
        }
      }

      window.pty.write(sessionId, command + "\r");
    } catch (err: any) {
      debugCache?.term.write(`\r\n\x1b[31mFailed to spawn: ${err?.message || err}\x1b[0m\r\n`);
      setIsRunning(false);
    }
  }, [configs, selectedIndex, cwd, killSession, mode, startDebug]);

  const handleStop = useCallback(() => {
    if (mode === "dap") {
      stopDebug();
    } else {
      killSession();
    }
  }, [mode, killSession, stopDebug]);

  const handlePause = useCallback(() => {
    if (debugCache?.sessionId) {
      // Send Ctrl+Z (SIGTSTP) to suspend the process
      window.pty.write(debugCache.sessionId, "\x1a");
    }
  }, []);

  const handleRestart = useCallback(() => {
    handleStop();
    // Small delay to let the process die before respawning
    setTimeout(() => handleRun(), 300);
  }, [handleStop, handleRun]);

  const bgColor = THEME_REGISTRY[theme]?.data?.colors?.["editor.background"] || "#1a1b2e";
  const running = mode === "dap" ? debugStatus === "running" || debugStatus === "paused" || debugStatus === "launching" : isRunning;

  return (
    <div className="absolute inset-0 flex flex-col" data-hint-group="debug" style={{ color: "var(--theme-fg)" }}>
      {/* Toolbar */}
      <div
        className="flex items-center gap-2 px-3 py-2 flex-shrink-0"
        style={{ borderBottom: "1px solid var(--theme-border)" }}
      >
        {/* Mode toggle */}
        <button
          onClick={() => setMode(mode === "pty" ? "dap" : "pty")}
          className="px-1.5 py-0.5 text-[10px] rounded cursor-pointer flex-shrink-0"
          style={{
            border: "1px solid var(--theme-border)",
            color: "var(--theme-fg-faint)",
            background: mode === "dap" ? "color-mix(in srgb, var(--theme-accent) 20%, transparent)" : "transparent",
          }}
          title="Toggle DAP/PTY mode"
        >
          {mode === "dap" ? "DAP" : "PTY"}
        </button>

        {/* Config dropdown */}
        <select
          value={selectedIndex}
          onChange={(e) => setSelectedIndex(Number(e.target.value))}
          disabled={configs.length === 0}
          className="text-xs px-2 py-1 min-w-[180px]"
          style={{
            background: "var(--theme-bg-lighter)",
            color: "var(--theme-fg)",
            border: "1px solid var(--theme-border)",
            borderRadius: 4,
            outline: "none",
          }}
        >
          {configs.length === 0 ? (
            <option>No configurations</option>
          ) : (
            configs.map((c, i) => (
              <option key={i} value={i}>
                {c.name || `Config ${i + 1}`}
              </option>
            ))
          )}
        </select>

        <input
          type="text"
          value={launchJsonPath}
          onChange={(e) => setLaunchJsonPath(e.target.value)}
          placeholder=".vscode/launch.json"
          className="text-xs px-2 py-1 flex-1 min-w-[120px]"
          style={{
            background: "var(--theme-bg-lighter)",
            color: "var(--theme-fg)",
            border: "1px solid var(--theme-border)",
            borderRadius: 4,
            outline: "none",
          }}
        />

        {/* DAP controls */}
        {mode === "dap" && debugStatus === "paused" && (
          <div className="flex items-center gap-1">
            <button onClick={() => doContinue()} className="p-1 cursor-pointer hover:bg-[var(--theme-bg-hover)]" style={{ borderRadius: 4, color: "var(--theme-fg-muted)" }} title="Continue">
              <Play size={12} />
            </button>
            <button onClick={() => doStepOver()} className="p-1 cursor-pointer hover:bg-[var(--theme-bg-hover)]" style={{ borderRadius: 4, color: "var(--theme-fg-muted)" }} title="Step Over">
              <ArrowRight size={12} />
            </button>
            <button onClick={() => doStepIn()} className="p-1 cursor-pointer hover:bg-[var(--theme-bg-hover)]" style={{ borderRadius: 4, color: "var(--theme-fg-muted)" }} title="Step In">
              <ArrowDown size={12} />
            </button>
            <button onClick={() => doStepOut()} className="p-1 cursor-pointer hover:bg-[var(--theme-bg-hover)]" style={{ borderRadius: 4, color: "var(--theme-fg-muted)" }} title="Step Out">
              <ArrowUp size={12} />
            </button>
          </div>
        )}

        {running ? (
          <div className="flex items-center gap-1">
            <button
              onClick={handlePause}
              className="flex items-center gap-1 px-2 py-1 text-xs cursor-pointer"
              style={{
                background: "var(--theme-bg-lighter)",
                color: "var(--theme-fg-muted)",
                border: "1px solid var(--theme-border)",
                borderRadius: 4,
              }}
              title="Pause (Ctrl+Z)"
            >
              <Pause size={12} weight="fill" />
            </button>
            <button
              onClick={handleRestart}
              className="flex items-center gap-1 px-2 py-1 text-xs cursor-pointer"
              style={{
                background: "var(--theme-bg-lighter)",
                color: "var(--theme-accent)",
                border: "1px solid var(--theme-border)",
                borderRadius: 4,
              }}
              title="Restart"
            >
              <ArrowClockwise size={12} weight="bold" />
            </button>
            <button
              onClick={handleStop}
              className="flex items-center gap-1 px-2 py-1 text-xs cursor-pointer"
              style={{
                background: "var(--theme-bg-lighter)",
                color: "#f7768e",
                border: "1px solid var(--theme-border)",
                borderRadius: 4,
              }}
              title="Stop"
            >
              <Stop size={12} weight="fill" />
            </button>
          </div>
        ) : (
          <button
            onClick={handleRun}
            disabled={configs.length === 0}
            className="flex items-center gap-1 px-2 py-1 text-xs cursor-pointer"
            style={{
              background: configs.length > 0 ? "var(--theme-accent)" : "var(--theme-bg-lighter)",
              color: configs.length > 0 ? "#fff" : "var(--theme-fg-faint)",
              border: "1px solid var(--theme-border)",
              borderRadius: 4,
              opacity: configs.length === 0 ? 0.5 : 1,
            }}
            title="Run"
          >
            <Play size={12} weight="fill" />
            Run
          </button>
        )}
      </div>

      {loadError && (
        <div
          className="px-3 py-1.5 text-xs flex-shrink-0"
          style={{ color: "#f7768e", background: "var(--theme-bg-lighter)" }}
        >
          {loadError}
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Terminal / Output area */}
        <div className="flex-1 overflow-hidden relative">
          {mode === "pty" ? (
            <div
              ref={containerRef}
              className="absolute inset-0"
              style={{ backgroundColor: bgColor, padding: "4px" }}
            />
          ) : (
            <div
              className="absolute inset-0 overflow-y-auto p-2 text-xs font-mono"
              style={{ backgroundColor: bgColor, color: "var(--theme-fg-muted)" }}
            >
              {debugOutput.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
              {debugStatus === "paused" && <div style={{ color: "var(--theme-accent)" }}>Paused</div>}
            </div>
          )}
          {/* Hidden container for xterm when in DAP mode */}
          {mode === "dap" && (
            <div ref={containerRef} style={{ width: 0, height: 0, overflow: "hidden", position: "absolute" }} />
          )}
        </div>

        {/* DAP side panels */}
        {mode === "dap" && (debugStatus === "paused" || debugStatus === "running") && (
          <div
            className="w-56 flex-shrink-0 overflow-y-auto text-xs"
            style={{ borderLeft: "1px solid var(--theme-border)", background: "var(--theme-bg-lighter)" }}
          >
            {/* Call Stack */}
            <div className="p-2">
              <div className="text-[10px] uppercase tracking-wider font-medium mb-1" style={{ color: "var(--theme-fg-faint)" }}>
                Call Stack
              </div>
              {callStack.map((frame, i) => (
                <div
                  key={frame.id}
                  className="py-0.5 px-1 cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                  style={{
                    color: i === 0 ? "var(--theme-accent)" : "var(--theme-fg-muted)",
                    borderRadius: 2,
                  }}
                >
                  <div className="truncate">{frame.name}</div>
                  <div className="truncate" style={{ color: "var(--theme-fg-faint)" }}>
                    {frame.filePath.split("/").pop()}:{frame.line}
                  </div>
                </div>
              ))}
              {callStack.length === 0 && (
                <div style={{ color: "var(--theme-fg-faint)" }}>No frames</div>
              )}
            </div>

            {/* Variables */}
            <div className="p-2" style={{ borderTop: "1px solid var(--theme-border)" }}>
              <div className="text-[10px] uppercase tracking-wider font-medium mb-1" style={{ color: "var(--theme-fg-faint)" }}>
                Variables
              </div>
              {variables.map((v, i) => (
                <div key={i} className="py-0.5 flex gap-1">
                  <span style={{ color: "var(--theme-accent-muted)" }}>{v.name}</span>
                  <span style={{ color: "var(--theme-fg-faint)" }}>=</span>
                  <span className="truncate" style={{ color: "var(--theme-fg-muted)" }}>{v.value}</span>
                </div>
              ))}
              {variables.length === 0 && (
                <div style={{ color: "var(--theme-fg-faint)" }}>No variables</div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
