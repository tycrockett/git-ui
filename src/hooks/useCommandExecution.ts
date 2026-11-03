import { useState, useRef } from "react";
import {
  parseCommand,
  createCommandContext,
  executeCommand,
  createCommandRegistry,
} from "../services/commands";
import { isInGit, getBranches, gitStatus } from "../services/git";
import { getDefaultStore } from "jotai";
import { settingsAtom } from "../stores/directoryStore";
import { openTerminalAtom, liveColumnsDirAtom, switchWorkspaceAtom, FLEET_DIR } from "../stores/editorStore";
import { refreshChangesAtom } from "../stores/changesStore";
import { refreshExpandedAtom } from "../stores/fileTreeStore";
import { gitStatusRefreshTriggerAtom } from "../stores/gitStatusTriggerStore";
import { expandScripts } from "../stores/boltCommandStore";
import type { CommandResult } from "../types/commands";
import type { Tab } from "../types/app";

const REPEAT_STAGGER_MS = 400;

const directCommand = async (context: any) => {
  const command = context.command.replace(":", "");
  const args = [...context.args];
  const directory = context.directory;

  const repeat = /^\*(\d+)$/.exec(args[args.length - 1] ?? "");
  const count = repeat ? Math.max(1, Number(repeat[1])) : 1;
  if (repeat) args.pop();

  const cmd = [command, ...args].join(" ");
  const store = getDefaultStore();

  for (let i = 0; i < count; i++) {
    // Stagger the spawns so n instances don't collide on ports at startup.
    if (i > 0) await new Promise((r) => setTimeout(r, REPEAT_STAGGER_MS));
    const sessionId = await store.set(openTerminalAtom, directory);

    setTimeout(() => {
      window.pty.write(sessionId, `${cmd}\n`);
    }, 300);

    const unsub = window.pty.onExit(({ sessionId: sid }) => {
      if (sid !== sessionId) return;
      unsub();
      store.set(refreshChangesAtom);
      store.set(refreshExpandedAtom);
      store.set(gitStatusRefreshTriggerAtom, (prev: number) => prev + 1);
    });
  }
};

interface UseCommandExecutionProps {
  settings: any;
  setSettings: (settings: any) => void;
  ports: { update: () => void };
  setStatus: (status: any) => void;
  onError?: (message: string) => void;
  onEmpty?: () => void;
  onEmitted?: (cmd: string) => void;
  requestCloseTab?: (tab: Tab, onConfirm?: () => Promise<boolean>) => void;
}

export const useCommandExecution = ({
  settings,
  setSettings,
  ports,
  setStatus,
  onError,
  onEmpty,
  onEmitted,
  requestCloseTab,
}: UseCommandExecutionProps) => {
  const [updatedAt, setUpdatedAt] = useState<number>(Date.now());
  const [loading, setLoading] = useState<boolean>(false);
  const [results, setResults] = useState<Record<string, CommandResult>>({});
  const runIdRef = useRef(0);

  const submit = async (typed: string, setCmd: (cmd: string) => void) => {
    // Switching directories (tab clicks) and every command all funnel through
    // submit, so a newer submit bumps this run id and any in-flight command
    // becomes stale. Deferred writes gate on isStale() so a slow command can't
    // yank the directory or clear loading out from under the command the user
    // actually cares about now.
    const myRun = ++runIdRef.current;
    const isStale = () => myRun !== runIdRef.current;
    let emitted = false;
    setLoading(true);

    let cmd: string;
    try {
      cmd = await expandScripts(typed);
    } catch (error) {
      if (!isStale()) setLoading(false);
      onError?.(error instanceof Error ? error.message : String(error));
      return;
    }

    // Rewrite @path/to-file → edit path/to-file
    const normalized = cmd.trimStart().startsWith("@")
      ? "edit " + cmd.trimStart().slice(1)
      : cmd;
    const { command, args } = parseCommand(normalized);

    let dir = settings.directory;
    const _setDirectory = (newDirectory: string) => {
      dir = newDirectory;
      if (isStale()) return;
      const store = getDefaultStore();
      // The fleet never moved settings.directory, so a cd back to it writes the same value and App's switch effect never fires.
      if (store.get(liveColumnsDirAtom) === FLEET_DIR) {
        store.set(switchWorkspaceAtom, { from: FLEET_DIR, to: newDirectory });
      }
      // Read the store, not the captured `settings`: a command can run in the
      // same tick as another settings write (the optimistic tab close).
      setSettings({ ...store.get(settingsAtom), directory: newDirectory });
    };

    const _setResults = (item: any) => {
      emitted = true;
      // An error card is the one output worth forcing the palette back open for
      // — commands on App's pre-close list would otherwise swallow it silently.
      if (item.type === "error") onError?.(item.message);
      if (item.type === "metadata") {
        ports.update();
      }

      if (item.type === "status") {
        setStatus((prev: any) => ({ ...prev, [item.key]: item.result }));
      }

      setResults((prev: any) => {
        const newObj = { ...prev };
        const newItem = { ...item, id: Date.now() };
        newObj[item.key] = newItem;
        return newObj;
      });
    };

    const context = createCommandContext(
      settings.directory,
      args,
      settings,
      {
        setDirectory: _setDirectory,
        add: _setResults,
        setResults,
        setStatus,
        setSettings,
        setCmd,
        requestCloseTab,
      },
      command,
      cmd.trim()
    );

    setCmd("");

    const reportError = (error: unknown) => {
      emitted = true;
      const message = error instanceof Error ? error.message : String(error);
      setResults((prev: any) => {
        const newObj = { ...prev };
        const errorItem = {
          type: "error" as const,
          key: "",
          message,
          id: Date.now(),
        };
        newObj[`error-${errorItem.id}`] = errorItem;
        return newObj;
      });
      onError?.(message);
    };

    if (command.startsWith(":")) {
      // directCommand spawns a PTY; if the daemon is out of pseudo-terminals it
      // rejects. Without this guard the rejection escaped submit, leaving the
      // input stuck in `loading` forever (the original "hang" bug).
      try {
        await directCommand(context);
      } catch (error) {
        reportError(error);
      } finally {
        setCmd("");
        if (!isStale()) {
          setLoading(false);
          if (!emitted) onEmpty?.();
        }
      }
      return;
    }

    const commands = createCommandRegistry();
    try {
      await executeCommand(command, context, commands);
    } catch (error) {
      reportError(error);
    } finally {
      // A newer submit superseded this one — let it own the post-command
      // refresh, loading, and input so we don't stomp its state.
      if (isStale()) return;
      // Before the git refresh below — that's ~30 spawns and the palette
      // shouldn't sit open and empty waiting on it.
      if (!emitted) onEmpty?.();
      else onEmitted?.(typed);
      const store = getDefaultStore();
      const currentDir = store.get(settingsAtom).directory;
      // A cd is already refreshed by everything keyed on the directory (useGitStatus, usePr, useTabBranchStatuses); repeating it here cost ~30 spawns.
      if (currentDir !== settings.directory) {
        setCmd("");
        setLoading(false);
        setUpdatedAt(Date.now());
        return;
      }
      const inGit = await isInGit(currentDir);
      if (inGit) {
        try {
          const branches = await getBranches(currentDir);
          // Don't overwrite gitStatus when we just ran "status" – it already has the correct result (e.g. branchStats for status --all)
          const shouldRefreshGitStatus = command !== "status";
          const gitStatusResult = shouldRefreshGitStatus
            ? await gitStatus({ ...context, directory: currentDir })
            : undefined;
          setStatus((prev: any) => ({
            ...prev,
            branches,
            inGit,
            ...(gitStatusResult !== undefined && {
              gitStatus: gitStatusResult || {},
            }),
          }));
        } catch (error) {
          console.error(error);
          setStatus((prev: any) => ({ ...prev, branches: {}, inGit }));
        }
      } else {
        setStatus((prev: any) => ({
          ...prev,
          branches: {},
          inGit,
          message: "",
        }));
      }
      setCmd("");
      setLoading(false);
      setUpdatedAt(Date.now());
      // push/fetch touch only .git/, which the file watcher ignores — without
      // this the ahead/behind badge stays stale until the window regains focus.
      store.set(gitStatusRefreshTriggerAtom, (prev: number) => prev + 1);
    }
  };

  return { loading, results, setResults, submit };
};
