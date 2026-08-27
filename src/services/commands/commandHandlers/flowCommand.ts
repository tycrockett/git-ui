import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openFlowAtom } from "../../../stores/editorStore";

export const flowCommand = async (
  _context: FullCommandContext
): Promise<void> => {
  getDefaultStore().set(openFlowAtom);
};
