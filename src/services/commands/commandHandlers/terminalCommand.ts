import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openTerminalAtom } from "../../../stores/editorStore";
import { loadChangedFilesAtom } from "../../../stores/changesStore";
import { refreshExpandedAtom } from "../../../stores/fileTreeStore";
import { gitStatusRefreshTriggerAtom } from "../../../stores/gitStatusTriggerStore";

export const terminalCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  const sessionId = await store.set(openTerminalAtom, context.directory);

  const unsub = window.pty.onExit(({ sessionId: sid }) => {
    if (sid !== sessionId) return;
    unsub();
    store.set(loadChangedFilesAtom);
    store.set(refreshExpandedAtom);
    store.set(gitStatusRefreshTriggerAtom, (prev: number) => prev + 1);
  });
};
