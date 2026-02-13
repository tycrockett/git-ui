import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openTerminalAtom } from "../../../stores/editorStore";

export const claudeCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  await store.set(openTerminalAtom, context.directory);
};
