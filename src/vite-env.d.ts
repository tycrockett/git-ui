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
}
