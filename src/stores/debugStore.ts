import { atom } from "jotai";

type DebugStatus = "idle" | "launching" | "running" | "paused" | "stopped";

type Breakpoint = {
  filePath: string;
  line: number;
  verified: boolean;
};

type StackFrame = {
  id: number;
  name: string;
  filePath: string;
  line: number;
  column: number;
};

type Variable = {
  name: string;
  value: string;
  type?: string;
  variablesReference: number;
};

export const debugSessionIdAtom = atom<string | null>(null);
export const debugStatusAtom = atom<DebugStatus>("idle");
export const breakpointsAtom = atom<Breakpoint[]>([]);
export const callStackAtom = atom<StackFrame[]>([]);
export const variablesAtom = atom<Variable[]>([]);
export const watchExpressionsAtom = atom<string[]>([]);
export const watchResultsAtom = atom<Record<string, string>>({});
export const debugOutputAtom = atom<string[]>([]);
export const selectedFrameAtom = atom<number>(0);

const ADAPTER_CONFIGS: Record<string, { command: string; args: string[] }> = {
  node: { command: "node", args: [] }, // placeholder
  python: { command: "python3", args: ["-m", "debugpy.adapter"] },
  go: { command: "dlv", args: ["dap"] },
};

export const toggleBreakpointAtom = atom(null, async (get, set, payload: { filePath: string; line: number }) => {
  const bps = get(breakpointsAtom);
  const existing = bps.findIndex((bp) => bp.filePath === payload.filePath && bp.line === payload.line);
  let newBps: Breakpoint[];
  if (existing >= 0) {
    newBps = bps.filter((_, i) => i !== existing);
  } else {
    newBps = [...bps, { filePath: payload.filePath, line: payload.line, verified: false }];
  }
  set(breakpointsAtom, newBps);

  // Sync with active DAP session
  const sessionId = get(debugSessionIdAtom);
  const status = get(debugStatusAtom);
  if (sessionId && (status === "running" || status === "paused")) {
    const lines = newBps.filter((bp) => bp.filePath === payload.filePath).map((bp) => bp.line);
    try {
      await window.dap.request(sessionId, "setBreakpoints", {
        source: { path: payload.filePath },
        breakpoints: lines.map((line) => ({ line })),
      });
    } catch {}
  }
});

export const startDebugSessionAtom = atom(null, async (get, set, payload: { type: string; program: string; cwd: string }) => {
  const { type, program, cwd } = payload;
  const config = ADAPTER_CONFIGS[type];
  if (!config) return;

  const sessionId = `dap-${Date.now()}`;
  set(debugSessionIdAtom, sessionId);
  set(debugStatusAtom, "launching");
  set(debugOutputAtom, []);
  set(callStackAtom, []);
  set(variablesAtom, []);

  try {
    await window.dap.start(sessionId, config.command, config.args, cwd);

    // Initialize
    await window.dap.request(sessionId, "initialize", {
      clientID: "grove",
      clientName: "Grove IDE",
      adapterID: type,
      pathFormat: "path",
      linesStartAt1: true,
      columnsStartAt1: true,
      supportsRunInTerminalRequest: false,
    });

    // Launch
    await window.dap.request(sessionId, "launch", {
      program,
      cwd,
      noDebug: false,
    });

    // Set breakpoints
    const bps = get(breakpointsAtom);
    const fileGroups = new Map<string, number[]>();
    for (const bp of bps) {
      const lines = fileGroups.get(bp.filePath) || [];
      lines.push(bp.line);
      fileGroups.set(bp.filePath, lines);
    }
    for (const [filePath, lines] of fileGroups) {
      await window.dap.request(sessionId, "setBreakpoints", {
        source: { path: filePath },
        breakpoints: lines.map((line) => ({ line })),
      });
    }

    // Configuration done
    await window.dap.request(sessionId, "configurationDone", {});
    set(debugStatusAtom, "running");
  } catch (err) {
    console.error("[DAP] Start failed:", err);
    set(debugStatusAtom, "stopped");
  }
});

export const stopDebugSessionAtom = atom(null, async (get, set) => {
  const sessionId = get(debugSessionIdAtom);
  if (!sessionId) return;
  try {
    await window.dap.request(sessionId, "disconnect", { terminateDebuggee: true });
  } catch {}
  await window.dap.stop(sessionId);
  set(debugStatusAtom, "idle");
  set(debugSessionIdAtom, null);
});

export const continueAtom = atom(null, async (get) => {
  const sessionId = get(debugSessionIdAtom);
  if (!sessionId) return;
  await window.dap.request(sessionId, "continue", { threadId: 1 });
});

export const stepOverAtom = atom(null, async (get) => {
  const sessionId = get(debugSessionIdAtom);
  if (!sessionId) return;
  await window.dap.request(sessionId, "next", { threadId: 1 });
});

export const stepInAtom = atom(null, async (get) => {
  const sessionId = get(debugSessionIdAtom);
  if (!sessionId) return;
  await window.dap.request(sessionId, "stepIn", { threadId: 1 });
});

export const stepOutAtom = atom(null, async (get) => {
  const sessionId = get(debugSessionIdAtom);
  if (!sessionId) return;
  await window.dap.request(sessionId, "stepOut", { threadId: 1 });
});

export const handleStoppedEventAtom = atom(null, async (get, set, _body: any) => {
  const sessionId = get(debugSessionIdAtom);
  if (!sessionId) return;

  set(debugStatusAtom, "paused");

  try {
    // Get threads
    const threads = await window.dap.request(sessionId, "threads", {});
    const threadId = threads.threads?.[0]?.id || 1;

    // Get stack trace
    const stackResponse = await window.dap.request(sessionId, "stackTrace", {
      threadId,
      startFrame: 0,
      levels: 20,
    });

    const frames: StackFrame[] = (stackResponse.stackFrames || []).map((f: any) => ({
      id: f.id,
      name: f.name,
      filePath: f.source?.path || "",
      line: f.line,
      column: f.column,
    }));
    set(callStackAtom, frames);

    // Get scopes and variables for top frame
    if (frames.length > 0) {
      const scopes = await window.dap.request(sessionId, "scopes", { frameId: frames[0].id });
      const vars: Variable[] = [];
      for (const scope of scopes.scopes || []) {
        if (scope.variablesReference > 0) {
          const varsResponse = await window.dap.request(sessionId, "variables", {
            variablesReference: scope.variablesReference,
          });
          for (const v of varsResponse.variables || []) {
            vars.push({
              name: v.name,
              value: v.value,
              type: v.type,
              variablesReference: v.variablesReference,
            });
          }
        }
      }
      set(variablesAtom, vars);
    }
  } catch (err) {
    console.error("[DAP] Error handling stopped event:", err);
  }
});

export const evaluateExpressionAtom = atom(null, async (get, set, expression: string) => {
  const sessionId = get(debugSessionIdAtom);
  if (!sessionId) return;
  const frames = get(callStackAtom);
  const frameId = frames[0]?.id;

  try {
    const result = await window.dap.request(sessionId, "evaluate", {
      expression,
      frameId,
      context: "watch",
    });
    const current = get(watchResultsAtom);
    set(watchResultsAtom, { ...current, [expression]: result.result || "" });
  } catch (err: any) {
    const current = get(watchResultsAtom);
    set(watchResultsAtom, { ...current, [expression]: err.message || "Error" });
  }
});
