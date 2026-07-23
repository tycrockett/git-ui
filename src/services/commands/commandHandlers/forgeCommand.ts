import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openBuildSdkAtom } from "../../../stores/editorStore";
import { discoveredBlocksAtom, loadBlocksAtom } from "../../../stores/buildSdkStore";
import { settingsAtom } from "../../../stores/directoryStore";

export const forgeCommand = async (
  _context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  store.set(openBuildSdkAtom);

  const dir = store.get(settingsAtom).directory;
  // Discover once on first open; a re-run leaves existing results in place
  // (the panel has its own reload control).
  if (dir && !store.get(discoveredBlocksAtom)) {
    store.set(loadBlocksAtom, dir);
  }
};
