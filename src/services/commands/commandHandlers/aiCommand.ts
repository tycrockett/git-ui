import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import {
  openClaudeTerminalAtom,
  openChangesAtom,
} from "../../../stores/editorStore";
import { loadChangedFilesAtom } from "../../../stores/changesStore";
import { refreshExpandedAtom } from "../../../stores/fileTreeStore";
import { gitStatusRefreshTriggerAtom } from "../../../stores/gitStatusTriggerStore";

const aiSessionIds = new Set<string>();

export function isAiSession(sessionId: string): boolean {
  return aiSessionIds.has(sessionId);
}

export const aiCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  const sessionId = await store.set(openClaudeTerminalAtom, context.directory);
  aiSessionIds.add(sessionId);

  // Build the command to type into the terminal
  const aiCommandStr = (context.settings as any).aiCommand || "claude";
  const args = (context.args || []).join(" ").trim();
  const cmd = args ? `${aiCommandStr} ${args}` : aiCommandStr;

  // Delay to let terminal initialize, then write command
  setTimeout(() => {
    window.pty.write(sessionId, `${cmd}\n`);
  }, 300);

  // Listen for this session's exit
  const unsub = window.pty.onExit(({ sessionId: sid }) => {
    if (sid !== sessionId) return;
    unsub();
    aiSessionIds.delete(sessionId);

    // Open changes panel and refresh state
    store.set(openChangesAtom);
    store.set(loadChangedFilesAtom);
    store.set(refreshExpandedAtom);
    store.set(gitStatusRefreshTriggerAtom, (prev: number) => prev + 1);
  });
};
