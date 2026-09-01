import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openPlanAtom } from "../../../stores/editorStore";

export const planCommand = async (
  _context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  store.set(openPlanAtom);
};
