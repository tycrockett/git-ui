import { atom, getDefaultStore } from "jotai";

// to is the member session ids a note mentioned; flags is the subset that has not read the board since.
export type BoardNote = { id: string; from: string; text: string; at: number; to?: string[]; flags?: string[] };
export type Board = { id: string; name: string; members: string[]; notes: BoardNote[] };

export const boardsAtom = atom<Board[]>([]);

let seq = 0;
const nextId = (p: string) => `${p}:${Date.now()}-${++seq}`;

export const findBoard = (boards: Board[], name: string) => {
  const key = name.trim().toLowerCase();
  return boards.find((b) => b.id === name || b.name.toLowerCase() === key);
};

const patch = (boards: Board[], id: string, fn: (b: Board) => Board) => boards.map((b) => (b.id === id ? fn(b) : b));

export const ensureBoardAtom = atom(null, (get, set, name: string): Board => {
  const existing = findBoard(get(boardsAtom), name);
  if (existing) return existing;
  const board: Board = { id: nextId("board"), name: name.trim(), members: [], notes: [] };
  set(boardsAtom, [...get(boardsAtom), board]);
  return board;
});

export const addMemberAtom = atom(null, (get, set, p: { boardId: string; sessionId: string }) =>
  set(boardsAtom, patch(get(boardsAtom), p.boardId, (b) => (b.members.includes(p.sessionId) ? b : { ...b, members: [...b.members, p.sessionId] }))),
);

export const removeMemberAtom = atom(null, (get, set, p: { boardId: string; sessionId: string }) =>
  set(boardsAtom, patch(get(boardsAtom), p.boardId, (b) => ({ ...b, members: b.members.filter((m) => m !== p.sessionId) }))),
);

export const postNoteAtom = atom(null, (get, set, p: { boardId: string; from: string; text: string; to?: string[]; flags?: string[] }) =>
  set(
    boardsAtom,
    patch(get(boardsAtom), p.boardId, (b) => ({
      ...b,
      notes: [...b.notes, { id: nextId("note"), from: p.from, text: p.text, at: Date.now(), ...(p.to?.length ? { to: p.to } : {}), ...(p.flags?.length ? { flags: p.flags } : {}) }],
    })),
  ),
);

export const clearFlagsAtom = atom(null, (get, set, p: { boardId: string; sessionId: string }) =>
  set(
    boardsAtom,
    patch(get(boardsAtom), p.boardId, (b) => ({
      ...b,
      notes: b.notes.map((n) => (n.flags?.includes(p.sessionId) ? { ...n, flags: n.flags.filter((f) => f !== p.sessionId) } : n)),
    })),
  ),
);

export const flaggedFor = (board: Board, sessionId: string) => board.notes.filter((n) => n.flags?.includes(sessionId));
export const lastSentTo = (board: Board, sessionId: string) => [...board.notes].reverse().find((n) => n.to?.includes(sessionId) || n.flags?.includes(sessionId));

export const deleteBoardAtom = atom(null, (get, set, boardId: string) => set(boardsAtom, get(boardsAtom).filter((b) => b.id !== boardId)));

// Members are pty session ids, which a restore replaces; renames are kept so boards loaded later still map.
const renamed = new Map<string, string>();
const remap = (boards: Board[]) =>
  boards.map((b) => ({
    ...b,
    members: b.members.map((m) => renamed.get(m) ?? m),
    notes: b.notes.map((n) => ({
      ...n,
      ...(n.to ? { to: n.to.map((f) => renamed.get(f) ?? f) } : {}),
      ...(n.flags ? { flags: n.flags.map((f) => renamed.get(f) ?? f) } : {}),
    })),
  }));

export function renameBoardMember(from: string, to: string) {
  if (from === to) return;
  renamed.set(from, to);
  const store = getDefaultStore();
  store.set(boardsAtom, remap(store.get(boardsAtom)));
}

const FILE = "boards.json";
const KEEP = 300;
let timer: ReturnType<typeof setTimeout> | null = null;
let loaded = false;

export function flushBoards() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!loaded) return;
  const boards = getDefaultStore()
    .get(boardsAtom)
    .map((b) => ({ ...b, notes: b.notes.slice(-KEEP) }));
  void window.store.write(FILE, { boards });
}

export async function initBoards(): Promise<() => void> {
  const store = getDefaultStore();
  try {
    const saved = await window.store.read(FILE);
    if (Array.isArray(saved?.boards)) {
      const merged = [...remap(saved.boards as Board[]), ...store.get(boardsAtom)];
      // StrictMode runs this twice, and each run used to append the file again.
      store.set(boardsAtom, merged.filter((b, i) => merged.findIndex((x) => x.id === b.id) === i));
    }
  } catch {
    // Nothing saved yet.
  }
  loaded = true;
  window.addEventListener("beforeunload", flushBoards);
  const unsub = store.sub(boardsAtom, () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(flushBoards, 500);
  });
  return () => {
    unsub();
    window.removeEventListener("beforeunload", flushBoards);
  };
}
