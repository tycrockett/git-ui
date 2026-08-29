import type { FullCommandContext } from "../../types/commands";
import type { Tab } from "../../types/app";

/**
 * Creates a command context from app state
 */
export const createCommandContext = (
  directory: string,
  args: string[],
  settings: any,
  callbacks: {
    setDirectory: (dir: string) => void;
    add: (item: any) => void;
    setResults: (results: any) => void;
    setStatus: (status: any) => void;
    setSettings: (settings: any) => void;
    setCmd?: (cmd: string) => void;
    requestCloseTab?: (tab: Tab, onConfirm?: () => Promise<boolean>) => void;
  },
  command: string,
  cmd: string
): FullCommandContext => {
  return {
    directory,
    args,
    verbose: settings.verbose,
    setDirectory: callbacks.setDirectory,
    add: callbacks.add,
    setResults: callbacks.setResults,
    setStatus: callbacks.setStatus,
    setSettings: callbacks.setSettings,
    setCmd: callbacks.setCmd,
    requestCloseTab: callbacks.requestCloseTab,
    command,
    cmd,
    settings,
  };
};
