import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openVisualizeAtom } from "../../../stores/editorStore";
import { loadImportGraphAtom } from "../../../stores/visualizeStore";

export const visualizeCommand = async (
  _context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  store.set(openVisualizeAtom);
  store.set(loadImportGraphAtom);
};
