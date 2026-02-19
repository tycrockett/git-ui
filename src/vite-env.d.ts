/// <reference types="vite/client" />

declare module "monaco-themes/themes/*.json" {
  const value: Record<string, unknown>;
  export default value;
}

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
  env: {
    homeDir: () => Promise<string>;
  };
  file: {
    read: (filePath: string) => Promise<string>;
    write: (filePath: string, content: string) => Promise<boolean>;
    mkdir: (dirPath: string) => Promise<boolean>;
    stat: (filePath: string) => Promise<{ exists: boolean; isFile: boolean; size: number }>;
    readdir: (dirPath: string) => Promise<{ name: string; isDirectory: boolean }[]>;
  };
  pty: {
    spawn: (
      cwd: string,
      cols?: number,
      rows?: number
    ) => Promise<{ sessionId: string }>;
    write: (sessionId: string, data: string) => Promise<void>;
    resize: (sessionId: string, cols: number, rows: number) => Promise<void>;
    ping: (sessionId: string) => Promise<{ alive: boolean }>;
    kill: (sessionId: string) => Promise<void>;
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
      content: string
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
  lifecycle: {
    onSuspend: (callback: () => void) => () => void;
    onResume: (callback: () => void) => () => void;
    relaunch: () => Promise<void>;
  };
}
