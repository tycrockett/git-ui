import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openFlowAtom, openFlowsAtom } from "../../../stores/editorStore";
import { getFlag } from "../../git/gitUtils";

export const flowCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  if (getFlag(context, "--list", "-l").present) store.set(openFlowsAtom);
  else store.set(openFlowAtom);
};
