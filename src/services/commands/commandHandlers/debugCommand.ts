import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openDebugAtom } from "../../../stores/editorStore";

export const debugCommand = async (
  _context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  store.set(openDebugAtom);
};
