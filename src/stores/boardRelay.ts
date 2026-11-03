import { atom } from "jotai";
import { boardsAtom, postNoteAtom } from "./boardStore";
import { hubTargetsAtom } from "./fleetStore";
import { queueSubmit } from "./terminalSendStore";

const mentions = (text: string, handle: string) =>
  new RegExp(`@${handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "i").test(text);

// Lives apart from boardStore because editorStore imports boardStore, and fleetStore imports editorStore.
export const postToBoardAtom = atom(null, (get, set, p: { boardId: string; from: string; fromTerm?: string; text: string }): string[] => {
  set(postNoteAtom, { boardId: p.boardId, from: p.from, text: p.text });
  const board = get(boardsAtom).find((b) => b.id === p.boardId);
  if (!board) return [];
  const hit = get(hubTargetsAtom).filter(
    (t) => t.kind === "terminal" && t.members[0].sessionId && t.members[0].sessionId !== p.fromTerm && board.members.includes(t.members[0].sessionId) && mentions(p.text, t.handle),
  );
  const flat = p.text.replace(/\s+/g, " ").trim();
  for (const t of hit)
    void queueSubmit(
      t.members[0].sessionId!,
      `Board "${board.name}": ${p.from} mentioned you: "${flat}". Read it with readBoard and answer with postBoard on board "${board.name}"; mention ${p.from} only if you need a reply.`,
    );
  return hit.map((t) => `@${t.handle}`);
});
