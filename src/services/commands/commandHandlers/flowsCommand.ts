import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openFlowsAtom } from "../../../stores/editorStore";

export const flowsCommand = async (
  _context: FullCommandContext
): Promise<void> => {
  getDefaultStore().set(openFlowsAtom);
};
