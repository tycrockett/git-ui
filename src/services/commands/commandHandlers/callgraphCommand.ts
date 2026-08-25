import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openCallgraphAtom } from "../../../stores/editorStore";
import { disconnectCallgraphAtom } from "../../../stores/callgraphStore";

export const callgraphCommand = async (
  _context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  // A fresh tab starts unconnected; re-running on an open tab just reveals it.
  if (store.set(openCallgraphAtom)) store.set(disconnectCallgraphAtom);
};
