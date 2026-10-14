import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import {
  createBoardAtom,
  findLiveBoard,
  openBoardByNameAtom,
  openRecentBoardAtom,
  restoreRevision,
  writeRevision,
} from "../../../stores/whiteboardStore";

export const whiteboardCommand = async (context: FullCommandContext): Promise<void> => {
  const store = getDefaultStore();
  const dir = context.settings?.directory;
  if (!dir) return;
  const [sub, ...rest] = context.args;
  const name = rest.join(" ").trim();

  if (sub === "new") {
    await store.set(createBoardAtom, { dir, name: name || "Untitled" });
  } else if (sub === "checkpoint") {
    const live = findLiveBoard(dir);
    if (live) await writeRevision(live, name || new Date().toLocaleString());
  } else if (sub === "restore") {
    const live = findLiveBoard(dir);
    if (live) await restoreRevision(live, name || undefined);
  } else if (sub) {
    await store.set(openBoardByNameAtom, { dir, name: context.args.join(" ") });
  } else {
    await store.set(openRecentBoardAtom, dir);
  }
};
