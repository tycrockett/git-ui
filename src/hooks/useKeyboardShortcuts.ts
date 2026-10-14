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
import { paneOverlayActiveAtom } from "../stores/paneOverlayStore";
import { workspaceOverlayActiveAtom } from "../stores/workspaceOverlayStore";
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
  // Tab cycling: the prefix that started the cycle, plus what Tab last wrote —
  // without them the second Tab would re-filter against the completed word and
  // only ever find itself.
  const tabPrefixRef = useRef("");
  const tabWroteRef = useRef<string | null>(null);
  const tabIndexRef = useRef(-1);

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
      const store = getDefaultStore();
      if (
        store.get(hintModeActiveAtom) ||
        store.get(paneOverlayActiveAtom) ||
        store.get(workspaceOverlayActiveAtom)
      )
        return;

      const isMonacoFocused = document.activeElement?.closest('.monaco-editor');
      const isTerminalFocused = document.activeElement?.closest('.xterm');
      if (isMonacoFocused && !e.metaKey && !e.ctrlKey) return;
      if (isTerminalFocused && !e.metaKey && !e.ctrlKey) return;
      const isWhiteboardFocused = document.activeElement?.closest(".excalidraw");
      if (isWhiteboardFocused && !e.metaKey && !e.ctrlKey) return;
      // This listener is capture-phase, so without a bail the autocomplete below
      // eats Space/Enter/Tab before the webview's URL bar ever sees them.
      if (document.activeElement?.hasAttribute("data-url-bar") && !e.metaKey && !e.ctrlKey) return;

      // Same reason, for every other text field in the app: plain keys belong to
      // whatever is focused. The command input is the one field this listener is
      // for, so it stays. Meta/ctrl still get through, as with Monaco and xterm.
      const active = document.activeElement;
      const isTextField =
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLInputElement &&
          !["button", "checkbox", "radio", "submit", "range", "color", "file"].includes(active.type)) ||
        (active instanceof HTMLElement && active.isContentEditable);
      if (isTextField && active !== inputRef.current && !e.metaKey && !e.ctrlKey) return;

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
          // Mid-cycle only while the input still holds what Tab last wrote
          const cycling = e.key === "Tab" && tabWroteRef.current === value;
          if (!cycling) {
            tabPrefixRef.current = value;
            tabIndexRef.current = -1;
          }
          const list = Object.keys(commandList).filter((item: string) =>
            item.startsWith(tabPrefixRef.current.toLowerCase())
          );
          if (list.length) {
            const next =
              e.key === "Tab"
                ? list[(tabIndexRef.current + 1) % list.length]
                : list[0];
            if (
              e.key === "Tab" ||
              ((e.key === " " || e.key === "Enter") && next !== value)
            ) {
              e.preventDefault();
              if (e.key === "Tab") {
                tabIndexRef.current = (tabIndexRef.current + 1) % list.length;
                tabWroteRef.current = next;
              }
              setCmd(e.key === " " ? `${next} ` : next);
            }
          }
        } else if (spaceCount === 1) {
          const split = cmdRef.current.split(" ");
          const first = split[0];
          const value = split[1];
          // The cd lookup below is async — without preventing the default now,
          // the native form submit fires with the pre-completion value.
          const isEnter = e.key === "Enter";
          if (isEnter) e.preventDefault();
          let completed: string | null = null;
          if (BRANCH_ARG_COMMANDS.has(first) && value.trim() && !value.startsWith("-")) {
            const list = statusRef.current?.branches?.list?.filter(
              (item: { name: string }) =>
                item.name.toLowerCase().includes(value.toLowerCase())
            );
            const next = list?.[0];
            if (next) completed = `${first} ${next.name}`;
          } else if (first === "cd") {
            const list = await ls(settingsRef.current.directory);
            const next = list.find((item: string) =>
              item.toLowerCase().startsWith(value.toLowerCase())
            );
            if (next) completed = `cd ${next}`;
          }
          if (completed && completed !== cmdRef.current) {
            setCmd(completed);
          } else if (isEnter) {
            void submit(cmdRef.current, setCmd);
          }
        }
        return;
      }

      // --- Declarative keybinding matching ---
      const context: Record<string, boolean> = {
        terminalFocus: !!isTerminalFocused,
        editorFocus: !!isMonacoFocused,
        whiteboardFocus: !!isWhiteboardFocused,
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
