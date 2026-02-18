import { useEffect, useRef, useState, useCallback } from "react";
import { useAtom } from "jotai";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { themeAtom } from "../../stores/themeStore";
import { settingsAtom } from "../../stores/directoryStore";
import { THEME_REGISTRY } from "../../services/monaco/monacoSetup";
import { monacoToXtermTheme } from "../../services/monaco/xtermTheme";
import { Play, Stop } from "@phosphor-icons/react";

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

  const [launchJsonPath, setLaunchJsonPath] = useState(".vscode/launch.json");
  const [configs, setConfigs] = useState<LaunchConfig[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const dataUnsubRef = useRef<(() => void) | null>(null);
  const exitUnsubRef = useRef<(() => void) | null>(null);

  const cwd = settings.directory;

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
        const parsed = JSON.parse(raw);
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

  // --- Create xterm on mount ---
  useEffect(() => {
    if (!containerRef.current) return;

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
    fitAddon.fit();

    termRef.current = term;
    fitAddonRef.current = fitAddon;

    // Send keystrokes to active PTY session
    term.onData((data) => {
      if (sessionIdRef.current) {
        window.pty.write(sessionIdRef.current, data);
      }
    });

    // ResizeObserver for auto-fit
    const resizeObserver = new ResizeObserver(() => {
      if (fitAddonRef.current && containerRef.current) {
        try {
          fitAddonRef.current.fit();
          const dims = fitAddonRef.current.proposeDimensions();
          if (dims && sessionIdRef.current) {
            window.pty.resize(sessionIdRef.current, dims.cols, dims.rows);
          }
        } catch {
          // ignore resize errors during teardown
        }
      }
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      // Kill any active session
      if (sessionIdRef.current) {
        window.pty.kill(sessionIdRef.current);
        sessionIdRef.current = null;
      }
      dataUnsubRef.current?.();
      exitUnsubRef.current?.();
      term.dispose();
      termRef.current = null;
      fitAddonRef.current = null;
    };
  }, []);

  // --- Update terminal theme ---
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = monacoToXtermTheme(theme);
    }
  }, [theme]);

  // --- Kill existing session helper ---
  const killSession = useCallback(() => {
    if (sessionIdRef.current) {
      window.pty.kill(sessionIdRef.current);
      sessionIdRef.current = null;
    }
    dataUnsubRef.current?.();
    dataUnsubRef.current = null;
    exitUnsubRef.current?.();
    exitUnsubRef.current = null;
    setIsRunning(false);
  }, []);

  // --- Run handler ---
  const handleRun = useCallback(async () => {
    const config = configs[selectedIndex];
    if (!config || !cwd) return;

    // Kill any existing session
    killSession();

    // Clear terminal
    termRef.current?.reset();

    const command = buildShellCommand(config, cwd);
    const configCwd = config.cwd
      ? config.cwd.replace(/\$\{workspaceFolder\}/g, cwd)
      : cwd;

    try {
      const { sessionId } = await window.pty.spawn(configCwd);
      sessionIdRef.current = sessionId;
      setIsRunning(true);

      // Wire PTY data to terminal
      const unsubData = window.pty.onData(({ sessionId: sid, data }) => {
        if (sid === sessionId) {
          termRef.current?.write(data);
        }
      });
      dataUnsubRef.current = unsubData;

      // Handle PTY exit
      const unsubExit = window.pty.onExit(({ sessionId: sid }) => {
        if (sid === sessionId) {
          sessionIdRef.current = null;
          dataUnsubRef.current?.();
          dataUnsubRef.current = null;
          exitUnsubRef.current?.();
          exitUnsubRef.current = null;
          setIsRunning(false);
        }
      });
      exitUnsubRef.current = unsubExit;

      // Fit and resize
      if (fitAddonRef.current) {
        fitAddonRef.current.fit();
        const dims = fitAddonRef.current.proposeDimensions();
        if (dims) {
          window.pty.resize(sessionId, dims.cols, dims.rows);
        }
      }

      // Write the command to the PTY
      window.pty.write(sessionId, command + "\r");
    } catch (err: any) {
      termRef.current?.write(`\r\n\x1b[31mFailed to spawn: ${err?.message || err}\x1b[0m\r\n`);
      setIsRunning(false);
    }
  }, [configs, selectedIndex, cwd, killSession]);

  const bgColor = THEME_REGISTRY[theme]?.data?.colors?.["editor.background"] || "#1a1b2e";

  return (
    <div className="absolute inset-0 flex flex-col" style={{ color: "var(--theme-fg)" }}>
      {/* Toolbar */}
      <div
        className="flex items-center gap-2 px-3 py-2 flex-shrink-0"
        style={{ borderBottom: "1px solid var(--theme-border)" }}
      >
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

        {/* launch.json path input */}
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

        {/* Run / Stop button */}
        {isRunning ? (
          <button
            onClick={killSession}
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
            Stop
          </button>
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

      {/* Error message */}
      {loadError && (
        <div
          className="px-3 py-1.5 text-xs flex-shrink-0"
          style={{ color: "#f7768e", background: "var(--theme-bg-lighter)" }}
        >
          {loadError}
        </div>
      )}

      {/* Terminal area */}
      <div
        ref={containerRef}
        className="flex-1 overflow-hidden"
        style={{ backgroundColor: bgColor, padding: "4px" }}
      />
    </div>
  );
}
