/// <reference types="vite/client" />

declare module "monaco-themes/themes/*.json" {
  const value: Record<string, unknown>;
  export default value;
}

// One card under an omp terminal: a subagent (its transcript tail) or an async bash/eval job
// (its command, and its output once delivered). Times are ms.
type OmpJob = {
  id: string;
  kind: "agent" | "bash" | "eval";
  label: string;
  status: string; // "running" | "completed" | "failed" | "cancelled" | "lost" | …
  startedAt: number;
  endedAt: number | null;
  events?: Array<{ kind: "task" | "user" | "text" | "tool"; text: string; tool?: string }>;
  // bash/eval only: the call's plain-text intent, and what the agent said right before launching it.
  intent?: string | null;
  why?: string | null;
  command?: string;
  output?: string | null;
};

type PermissionRow = {
  id: string;
  label: string;
  description: string;
  status: "granted" | "denied" | "not-determined" | "restricted" | "unknown" | "unchecked";
  canRequest: boolean;
};

type BrowserTarget = {
  app: string;
  kind: "chromium" | "safari" | "none";
  windowId: number | null;
  title: string;
  key: string;
};

type PendingQuestion = {
  toolUseId: string;
  header: string | null;
  question: string;
  multiSelect: boolean;
  options: Array<{ label: string; description: string }>;
};

type SessionBrief = {
  // null unless that claude is blocked on an AskUserQuestion.
  pendingQuestion: PendingQuestion | null;
  // The tail of the conversation, oldest first.
  messages: Array<{ role: "user" | "assistant"; text: string }>;
};

type TranscriptEvent = { at?: number } & (
  | { type: "spawn"; from: string; id: string; title: string; kind: string; name?: string; detail?: string }
  | { type: "read" | "write"; from: string; id: string; tool: string; file: string; shell?: boolean }
  | { type: "message"; from: string; id?: string; to: string }
  | { type: "tool"; from: string; id: string; name: string; detail: string; program?: string; resource?: { id: string; title: string; detail?: string } }
  | { type: "mcp"; from: string; id: string; server: string; tool: string }
  | { type: "result"; from: string; id: string; task?: string }
  | { type: "task"; from: string; id: string; title: string; kind: string; detail?: string }
  | { type: "note"; from: string; task: string; text: string }
  | { type: "stop"; from: string; task: string }
  | { type: "turn"; from: string }
  | { type: "say"; from: string; text: string }
  | { type: "done"; from: string }
  | { type: "branch"; from: string; cwd: string; branch: string }
  | { type: "chip"; from: string; kind: "hook" | "memory" | "ide" | "pr" | "model" | "cost"; title: string; detail?: string; url?: string }
);

type ClaudeSession = {
  pid: number;
  sessionId: string;
  cwd: string;
  status: string;
  label: string | null;
  mtimeMs: number;
};

interface Window {
  cli: {
    git: (
      args: string[],
      cwd: string
    ) => Promise<{ stdout: string; stderr: string; code: number }>;
    node: (
      args: string[],
      cwd: string
    ) => Promise<{ stdout: string; stderr: string; code: number }>;
    run: (
      cmd: string,
      args: string[],
      cwd: string
    ) => Promise<{ stdout: string; stderr: string; code: number }>;
    interactive: {
      start: (
        cmd: string,
        args: string[],
        cwd: string
      ) => Promise<{ sessionId: string }>;
      input: (sessionId: string, data: string) => Promise<void>;
      kill: (sessionId: string) => Promise<void>;
      onOutput: (
        callback: (data: {
          sessionId: string;
          data: string;
          type: "stdout" | "stderr";
        }) => void
      ) => () => void;
      onClosed: (
        callback: (data: { sessionId: string; code: number }) => void
      ) => () => void;
    };
  };
  store: {
    read: (filename: string) => Promise<any>;
    write: (filename: string, data: any) => Promise<boolean>;
    path: (filename: string) => Promise<string>;
  };
  ai: {
    list: () => Promise<import("./services/ai/presets").AiListResult>;
    save: (
      provider: Partial<import("./services/ai/presets").AiProvider> & {
        id: string;
        apiKey?: string | null;
      }
    ) => Promise<import("./services/ai/presets").AiListResult>;
    remove: (id: string) => Promise<import("./services/ai/presets").AiListResult>;
    setDefault: (
      id: string
    ) => Promise<import("./services/ai/presets").AiListResult>;
    test: (id: string) => Promise<{ ok: true }>;
    complete: (request: {
      system: string;
      user: string;
      temperature?: number;
    }) => Promise<string>;
  };
  env: {
    homeDir: () => Promise<string>;
  };
  dialog: {
    openDirectory: (defaultPath?: string) => Promise<string | null>;
    saveFile: (defaultPath?: string) => Promise<string | null>;
  };
  lsp: {
    start: (serverId: string, command: string, args: string[], cwd: string) => Promise<{ success: boolean }>;
    stop: (serverId: string) => Promise<{ success: boolean }>;
    request: (serverId: string, method: string, params: any) => Promise<any>;
    notify: (serverId: string, method: string, params: any) => Promise<{ success: boolean }>;
    detect: (command: string) => Promise<{ available: boolean; path: string }>;
    onNotification: (callback: (data: { serverId: string; method: string; params: any }) => void) => () => void;
  };
  dap: {
    start: (sessionId: string, command: string, args: string[], cwd: string) => Promise<{ success: boolean }>;
    request: (sessionId: string, command: string, args: any) => Promise<any>;
    stop: (sessionId: string) => Promise<{ success: boolean }>;
    onEvent: (callback: (data: { sessionId: string; event: string; body: any }) => void) => () => void;
    onOutput: (callback: (data: { sessionId: string; output: string; category: string }) => void) => () => void;
  };
  git: {
    stagePatch: (patch: string, cwd: string) => Promise<{ success: boolean }>;
  };
  file: {
    read: (filePath: string) => Promise<string>;
    write: (filePath: string, content: string) => Promise<boolean>;
    mkdir: (dirPath: string) => Promise<boolean>;
    stat: (filePath: string) => Promise<{ exists: boolean; isFile: boolean; size: number; birthtimeMs: number; mtimeMs: number }>;
    readdir: (dirPath: string) => Promise<{ name: string; isDirectory: boolean; isSymlink: boolean }[]>;
    rename: (oldPath: string, newPath: string) => Promise<boolean>;
    delete: (filePath: string) => Promise<boolean>;
  };
  pty: {
    spawn: (
      cwd: string,
      cols?: number,
      rows?: number,
      env?: Record<string, string>
    ) => Promise<{ sessionId: string }>;
    write: (sessionId: string, data: string) => Promise<void>;
    resize: (sessionId: string, cols: number, rows: number) => Promise<void>;
    ping: (sessionId: string) => Promise<{ alive: boolean }>;
    kill: (sessionId: string) => Promise<void>;
    list: () => Promise<{
      sessions: Array<{
        sessionId: string;
        pid: number;
        cwd: string;
        cols: number;
        rows: number;
        lastCommand: string | null;
        alive: boolean;
      }>;
    }>;
    // null means the daemon couldn't be reached — distinct from {} ("no live
    // terminals"), which is a real answer callers are allowed to act on.
    status: () => Promise<
      Record<
        string,
        {
          status: "idle" | "working" | "agent";
          label: string;
          prompt: string | null;
          needsInput: boolean;
          agent: "claude" | "omp" | null;
          agentPid: number | null;
          agentSessionId: string | null;
          agentResume: string | null;
          lastOutputAt: number;
        }
      > | null
    >;
    attach: (sessionId: string) => Promise<{
      sessionId: string;
      replay: string;
      pid: number;
    }>;
    reconcile: (keep: string[]) => Promise<{ killed: number; remaining?: number }>;
    // null = no buffer for that session. ANSI stripped; the last `lines` lines.
    tail: (sessionId: string, lines?: number) => Promise<string | null>;
    respawn: (
      sessionId: string,
      cwd: string,
      cols?: number,
      rows?: number
    ) => Promise<{ sessionId: string }>;
    onData: (
      callback: (data: { sessionId: string; data: string }) => void
    ) => () => void;
    onExit: (
      callback: (data: {
        sessionId: string;
        exitCode: number;
        signal: number;
      }) => void
    ) => () => void;
  };
  format: {
    prettier: (
      filePath: string,
      content: string,
      cwd?: string,
      language?: string,
      boltConfig?: { tabSize?: number; insertSpaces?: boolean }
    ) => Promise<{ success: boolean; formatted?: string; error?: string }>;
  };
  lint: {
    eslint: (
      filePath: string,
      content: string,
      cwd: string
    ) => Promise<{
      success: boolean;
      diagnostics?: Array<{
        severity: number;
        message: string;
        startLine: number;
        startCol: number;
        endLine: number;
        endCol: number;
        ruleId: string | null;
      }>;
    }>;
  };
  search: {
    execute: (opts: {
      query: string;
      cwd: string;
      caseSensitive: boolean;
      regex: boolean;
      sessionId: string;
      includeGlob?: string;
      excludeGlob?: string;
    }) => Promise<void>;
    cancel: (sessionId: string) => Promise<void>;
    onResult: (
      callback: (data: { sessionId: string; line?: string; data?: any }) => void
    ) => () => void;
    onDone: (
      callback: (data: { sessionId: string }) => void
    ) => () => void;
    definition: (opts: {
      symbol: string;
      cwd: string;
    }) => Promise<Array<{ filePath: string; line: number; column: number; text: string }>>;
  };
  watch: {
    start: (directory: string) => Promise<boolean>;
    stop: (directory: string) => Promise<boolean>;
    onChanged: (
      callback: (payload: {
        directory: string;
        event: string;
        path: string;
        relativePath: string;
      }) => void
    ) => () => void;
    cleanup: () => void;
  };
  claude: {
    sessions: (directory: string) => Promise<ClaudeSession[]>;
    // null when there's no transcript for that pid.
    sessionBrief: (claudePid: number) => Promise<SessionBrief | null>;
    // Resolves to the tailed sessionId, or null when that pid has no transcript.
    tailStart: (termId: string, claudePid: number) => Promise<string | null>;
    tailStop: (termId: string) => Promise<boolean>;
    onTail: (callback: (payload: { termId: string; events: TranscriptEvent[]; replay: boolean }) => void) => () => void;
  };
  agents: {
    run: (
      jobId: string,
      cwd: string,
      prompt: string,
      resume?: string | null
    ) => Promise<{ started?: boolean; error?: string }>;
    cancel: (jobId: string) => Promise<{ stopped: boolean }>;
    // Every prompt typed in the agent session `pid` is running, oldest first; [] when unreadable.
    prompts: (agent: string, pid: number) => Promise<string[]>;
    // The subagents and background jobs of the omp session jsonl `session` that are running or
    // settled in the last two minutes, oldest first; [] when unreadable.
    ompJobs: (session: string) => Promise<OmpJob[]>;
    // Raw stream-json records from `claude -p`, plus a synthetic `done`.
    onEvent: (
      callback: (data: { jobId: string; event: any }) => void
    ) => () => void;
  };
  mcp: {
    onRequest: (
      callback: (data: { requestId: string; channel: string; data: any }) => void
    ) => () => void;
    respond: (requestId: string, result: any, error?: string) => Promise<void>;
    setWorkspace: (folders: string[]) => Promise<void>;
    selection: (params: {
      filePath?: string;
      text?: string;
      cwd?: string;
      selection: {
        start: { line: number; character: number };
        end: { line: number; character: number };
      };
    }) => Promise<void>;
  };
  permissions: {
    list: () => Promise<PermissionRow[]>;
    request: (id: string) => Promise<PermissionRow["status"]>;
    reveal: (id: string) => Promise<void>;
  };
  browsers: {
    list: () => Promise<BrowserTarget[]>;
    thumbnails: () => Promise<{ name: string; dataUrl: string }[]>;
    open: (target: BrowserTarget | null, url: string) => Promise<void>;
    route: (url: string) => Promise<void>;
    onPick: (callback: (url: string) => void) => () => void;
  };
  webview: {
    preloadPath: string;
    capture: (id: number) => Promise<boolean>;
    screenshot: (
      id: number,
      rect?: { x: number; y: number; width: number; height: number }
    ) => Promise<string | null>;
    saveImage: (dataUrl: string, filePath: string) => Promise<{ path: string } | { error: string }>;
    click: (id: number, x: number, y: number) => Promise<boolean>;
    insertText: (id: number, text: string) => Promise<boolean>;
    logs: (id: number, kind: "console" | "network") => Promise<any[]>;
    devtools: (id: number) => Promise<boolean>;
    responseBody: (
      id: number,
      requestId: string
    ) => Promise<{ body: string; base64Encoded: boolean } | { error: string }>;
    onKey: (
      callback: (input: {
        key: string;
        code: string;
        meta: boolean;
        control: boolean;
        shift: boolean;
        alt: boolean;
      }) => void
    ) => () => void;
  };
  lifecycle: {
    onSuspend: (callback: () => void) => () => void;
    onResume: (callback: () => void) => () => void;
    onBoltCompose: (callback: () => void) => () => void;
    relaunch: () => Promise<void>;
    quit: () => Promise<void>;
    // false when the window is focused, or notifications are unavailable.
    notify: (title: string, body: string) => Promise<boolean>;
  };
}
