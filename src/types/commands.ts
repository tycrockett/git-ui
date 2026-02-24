import type { CommandContext } from "../services/git/gitUtils";

export type CommandResult = {
  type:
    | "message"
    | "status"
    | "output"
    | "error"
    | "help"
    | "metadata"
    | "git-message"
    | "direct"
    | "interactive"
    | "diff"
    | "conflict";
  key: string;
  message?: string;
  result?: any;
  hide?: boolean;
  id?: number;
  data?: any;
  sessionId?: string;
};

export type CommandHandler = {
  type: "built-in" | "git" | "terminal";
  execute: (context: FullCommandContext) => Promise<void | null>;
  description?: string;
};

export type FullCommandContext = CommandContext & {
  setDirectory: (directory: string) => void;
  setResults: (results: Record<string, CommandResult>) => void;
  setStatus: (status: any) => void;
  setSettings: (settings: any) => void;
  setCmd?: (cmd: string) => void;
  command: string;
  cmd: string;
  settings: any;
};

export type ParsedCommand = {
  command: string;
  args: string[];
};
