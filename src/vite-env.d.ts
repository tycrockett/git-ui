/// <reference types="vite/client" />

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
  };
  env: {
    homeDir: () => Promise<string>;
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
  drawer: {
    show: () => Promise<void>;
    hide: () => Promise<void>;
    toggle: () => Promise<void>;
    isVisible: () => Promise<boolean>;
    onVisibilityChange: (callback: (visible: boolean) => void) => () => void;
  };
}
