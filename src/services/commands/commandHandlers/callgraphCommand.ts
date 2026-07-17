import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openCallgraphAtom } from "../../../stores/editorStore";
import { buildCallGraphAtom, callGraphAtom } from "../../../stores/callgraphStore";
import { settingsAtom } from "../../../stores/directoryStore";

export const callgraphCommand = async (
  _context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  store.set(openCallgraphAtom);

  const dir = store.get(settingsAtom).directory;
  // Build once on first open; leave an existing graph in place on re-run.
  if (dir && !store.get(callGraphAtom)) {
    store.set(buildCallGraphAtom, dir);
  }
};
