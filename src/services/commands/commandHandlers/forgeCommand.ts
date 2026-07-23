import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openBuildSdkAtom } from "../../../stores/editorStore";

export const forgeCommand = async (
  _context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  store.set(openBuildSdkAtom);
};
