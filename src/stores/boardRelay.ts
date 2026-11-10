import { atom } from "jotai";
import { boardsAtom, postNoteAtom } from "./boardStore";
import { hubTargetsAtom } from "./fleetStore";
import { queueSubmit } from "./terminalSendStore";

const mentions = (text: string, handle: string) =>
  new RegExp(`@${handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "i").test(text);

// Lives apart from boardStore because editorStore imports boardStore, and fleetStore imports editorStore.
// Only a push types into a session; otherwise a mention just flags the note until that session reads the board.
export const postToBoardAtom = atom(
  null,
  (get, set, p: { boardId: string; from: string; fromTerm?: string; text: string; push?: boolean }): { pushed: string[]; flagged: string[] } => {
    const board = get(boardsAtom).find((b) => b.id === p.boardId);
    if (!board) return { pushed: [], flagged: [] };
    const hit = get(hubTargetsAtom).filter(
      (t) => t.kind === "terminal" && t.members[0].sessionId && t.members[0].sessionId !== p.fromTerm && board.members.includes(t.members[0].sessionId) && mentions(p.text, t.handle),
    );
    const handles = hit.map((t) => `@${t.handle}`);
    const to = hit.map((t) => t.members[0].sessionId!);
    if (!p.push) {
      set(postNoteAtom, { boardId: p.boardId, from: p.from, text: p.text, to, flags: to });
      return { pushed: [], flagged: handles };
    }
    set(postNoteAtom, { boardId: p.boardId, from: p.from, text: p.text, to });
    const flat = p.text.replace(/\s+/g, " ").trim();
    for (const t of hit)
      void queueSubmit(
        t.members[0].sessionId!,
        `Board "${board.name}": ${p.from} mentioned you: "${flat}". Read it with readBoard and answer with postBoard on board "${board.name}", mentioning ${p.from} without push so your answer waits on the board as a flag instead of typing into their session.`,
      );
    return { pushed: handles, flagged: [] };
  },
);
