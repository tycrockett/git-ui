import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openVisualizeAtom } from "../../../stores/editorStore";
import {
  loadVisualizeDirectoryAtom,
  visualizeDirectoryAtom,
} from "../../../stores/visualizeStore";
import { settingsAtom } from "../../../stores/directoryStore";

export const visualizeCommand = async (
  _context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  store.set(openVisualizeAtom);

  // Keep the last-picked directory across re-runs; fall back to the repo root.
  const dir = store.get(visualizeDirectoryAtom) || store.get(settingsAtom).directory;
  if (dir) {
    store.set(loadVisualizeDirectoryAtom, dir);
  }
};
