import { useEffect, useRef, useMemo } from "react";
import { useAtomValue, getDefaultStore } from "jotai";
import { ls } from "../utils/directoryUtils";
import {
  keybindingsAtom,
  matchesEvent,
  evaluateWhen,
  createCommandHandlers,
} from "../services/keybindings/keybindings";
import { BRANCH_ARG_COMMANDS } from "../services/commands/commandRegistry";
import { hintModeActiveAtom } from "../stores/hintStore";
import type { Tab } from "../types/app";

interface UseKeyboardShortcutsProps {
  cmd: string;
  setCmd: (cmd: string) => void;
  settings: any;
  commands: Record<string, any>;
  status: any;
  submit: (cmd: string, setCmd: (cmd: string) => void) => Promise<void>;
  inputRef: React.RefObject<HTMLInputElement>;
  openPalette: () => void;
  requestCloseTab: (tab: Tab) => void;
}

export const useKeyboardShortcuts = ({
  cmd,
  setCmd,
  settings,
  commands,
  status,
  submit,
  inputRef,
  openPalette,
  requestCloseTab,
}: UseKeyboardShortcutsProps) => {
  const cmdRef = useRef(cmd);
  const statusRef = useRef(status);
  const settingsRef = useRef(settings);

  useEffect(() => {
    cmdRef.current = cmd;
  }, [cmd]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const parsedKeybindings = useAtomValue(keybindingsAtom);

  const commandHandlers = useMemo(
    () => createCommandHandlers({ setCmd, submit, inputRef, settingsRef, openPalette, requestCloseTab }),
    [setCmd, submit, inputRef, openPalette, requestCloseTab]
  );

  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      if (getDefaultStore().get(hintModeActiveAtom)) return;

      const isMonacoFocused = document.activeElement?.closest('.monaco-editor');
      const isTerminalFocused = document.activeElement?.closest('.xterm');
      if (isMonacoFocused && !e.metaKey && !e.ctrlKey) return;
      if (isTerminalFocused && !e.metaKey && !e.ctrlKey) return;
      // This listener is capture-phase, so without a bail the autocomplete below
      // eats Space/Enter/Tab before the webview's URL bar ever sees them.
      if (document.activeElement?.hasAttribute("data-url-bar") && !e.metaKey && !e.ctrlKey) return;

      // --- Autocomplete logic (Tab/Space/Enter) — kept as-is ---
      if ((e.key === " " || e.key === "Tab" || e.key === "Enter") && !e.metaKey && !e.ctrlKey) {
        // If Enter is pressed with empty command, submit and skip autocorrection
        if (e.key === "Enter" && cmdRef.current.trim() === "") {
          e.preventDefault();
          void submit("", setCmd);
          return;
        }

        if (e.key === "Tab") {
          e.preventDefault();
        }
        const spaceCount = cmdRef.current.split(" ").length - 1;

        if (spaceCount === 0) {
          const value = cmdRef.current.trim();
          const commandList = {
            ...commands,
            ...(settingsRef.current?.commands || {}),
          };
          const list = Object.keys(commandList).filter((item: string) =>
            item.startsWith(value.toLowerCase())
          );
          const next = list[0];
          if (next) {
            if (
              e.key === "Tab" ||
              ((e.key === " " || e.key === "Enter") && next !== value)
            ) {
              e.preventDefault();
              setCmd(e.key === " " ? `${next} ` : next);
            }
          }
        } else if (spaceCount === 1) {
          const split = cmdRef.current.split(" ");
          const first = split[0];
          const value = split[1];
          if (BRANCH_ARG_COMMANDS.has(first) && value.trim() && !value.startsWith("-")) {
            const list = statusRef.current?.branches?.list?.filter(
              (item: { name: string }) =>
                item.name.toLowerCase().includes(value.toLowerCase())
            );
            const next = list?.[0];
            if (next) {
              setCmd(`${first} ${next.name}`);
            }
          } else if (first === "cd") {
            const list = await ls(settingsRef.current.directory);
            const next = list.find((item: string) =>
              item.toLowerCase().startsWith(value.toLowerCase())
            );
            if (next) {
              setCmd(`cd ${next}`);
            }
          }
        }
        return;
      }

      // --- Declarative keybinding matching ---
      const context: Record<string, boolean> = {
        terminalFocus: !!isTerminalFocused,
        editorFocus: !!isMonacoFocused,
      };

      for (const binding of parsedKeybindings) {
        if (matchesEvent(e, binding.combo) && evaluateWhen(binding.when, context)) {
          e.preventDefault();
          e.stopPropagation(); // xterm/Monaco ignore defaultPrevented, so a claimed key must not reach them

          commandHandlers[binding.command]?.(binding.args);
          return;
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [commands, submit, setCmd, inputRef, commandHandlers, parsedKeybindings]);
};
