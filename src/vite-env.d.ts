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
}
