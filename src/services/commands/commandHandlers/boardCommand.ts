import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { focusedTerminalAtom } from "../../../stores/editorStore";
import { setGraphPageAtom } from "../../../stores/termGraphStore";
import { addMemberAtom, boardsAtom, ensureBoardAtom } from "../../../stores/boardStore";

export const boardCommand = async (context: FullCommandContext): Promise<void> => {
  const store = getDefaultStore();
  const name = context.args.join(" ").trim();
  if (name) {
    const termId = store.get(focusedTerminalAtom);
    if (!termId) throw new Error("board opens in a terminal's panel; focus a terminal first");
    const board = store.set(ensureBoardAtom, name);
    store.set(addMemberAtom, { boardId: board.id, sessionId: termId });
    store.set(setGraphPageAtom, { termId, page: "board" });
    return;
  }
  const boards = store.get(boardsAtom);
  context.add?.({
    type: "git-message",
    key: "boardList",
    message: boards.length ? boards.map((b) => `${b.name} (${b.members.length} member${b.members.length === 1 ? "" : "s"})`).join("\n") : "No boards yet. Run `board <name>` to make one.",
    icon: "terminal",
  });
};
