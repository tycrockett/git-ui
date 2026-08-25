import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openCallgraphAtom } from "../../../stores/editorStore";

export const callgraphCommand = async (
  _context: FullCommandContext
): Promise<void> => {
  getDefaultStore().set(openCallgraphAtom);
};
