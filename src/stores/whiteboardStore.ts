import { atom, getDefaultStore } from "jotai";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  docPath,
  emptySemantics,
  indexPath,
  migrateDoc,
  migrateIndex,
  migrateSemantics,
  pushRevision,
  revisionsPath,
  semanticPath,
  slugId,
  type BoardDoc,
  type BoardMeta,
  type Revision,
  type Semantics,
} from "../services/whiteboard/doc";
import { openWhiteboardAtom, openWorkspaceTerminalAtom } from "./editorStore";
import { activeSessionAtom, hostTerminalAtom } from "./ontologyStore";
import { settingsAtom } from "./directoryStore";
import { bracketedPaste, shellQuote } from "../services/ontology/prompt";
import { trimSlash } from "../services/ontology/normalize";
import { buildProposal, splitConflicts, type Op, type Proposal } from "../services/whiteboard/ops";

// Lazy: keybindings import this store at startup, and Excalidraw reads window.location as it loads.
const excalidraw = () => import("../services/whiteboard/apply");

export const boardsByDirAtom = atom<Record<string, BoardMeta[]>>({});

export type LiveBoard = {
  id: string;
  dir: string;
  api: ExcalidrawImperativeAPI;
  semantics: Semantics;
  files: Record<string, any>;
  savedVersion: number;
  dirtySinceRevision: boolean;
  outcomes: Outcome[];
};

export type Outcome = { proposalId: string; summary: string; result: "accepted" | "rejected"; applied: number; conflicts: string[]; at: number };

export const proposalsAtom = atom<Record<string, Proposal[]>>({});

const isPreview = (e: { customData?: Record<string, any> }) => !!e.customData?.preview;

export const liveBoards = new Map<string, LiveBoard>();
let lastFocused: string | null = null;

export const markBoardFocused = (id: string) => {
  lastFocused = id;
};

export const findLiveBoard = (dir: string, boardId?: string): LiveBoard | null => {
  const trimmed = dir.replace(/\/+$/, "");
  if (boardId) {
    const b = liveBoards.get(boardId);
    return b && b.dir === trimmed ? b : null;
  }
  const focused = lastFocused ? liveBoards.get(lastFocused) : undefined;
  if (focused && focused.dir === trimmed) return focused;
  for (const b of liveBoards.values()) if (b.dir === trimmed) return b;
  return null;
};

export const loadBoardsAtom = atom(null, async (get, set, dir: string) => {
  const boards = migrateIndex(await window.store.read(indexPath(dir)));
  set(boardsByDirAtom, { ...get(boardsByDirAtom), [dir]: boards });
  return boards;
});

const writeIndex = (dir: string, boards: BoardMeta[]) => window.store.write(indexPath(dir), { boards });

export const createBoardAtom = atom(null, async (get, set, payload: { dir: string; name: string }) => {
  const dir = payload.dir.replace(/\/+$/, "");
  const boards = get(boardsByDirAtom)[dir] ?? (await set(loadBoardsAtom, dir));
  const meta: BoardMeta = { id: slugId(payload.name), name: payload.name.trim() || "Untitled", updatedAt: Date.now() };
  const next = [...boards, meta];
  set(boardsByDirAtom, { ...get(boardsByDirAtom), [dir]: next });
  await writeIndex(dir, next);
  set(openWhiteboardAtom, { dir, id: meta.id, name: meta.name });
  return meta;
});

export const openBoardByNameAtom = atom(null, async (_get, set, payload: { dir: string; name: string }) => {
  const dir = payload.dir.replace(/\/+$/, "");
  const boards = await set(loadBoardsAtom, dir);
  const q = payload.name.trim().toLowerCase();
  const hit = boards.find((b) => b.name.toLowerCase() === q) ?? boards.find((b) => b.name.toLowerCase().startsWith(q));
  if (hit) {
    set(openWhiteboardAtom, { dir, id: hit.id, name: hit.name });
    return hit;
  }
  return set(createBoardAtom, { dir, name: payload.name });
});

export const openRecentBoardAtom = atom(null, async (_get, set, dir: string) => {
  const trimmed = dir.replace(/\/+$/, "");
  const boards = await set(loadBoardsAtom, trimmed);
  const recent = [...boards].sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (recent) set(openWhiteboardAtom, { dir: trimmed, id: recent.id, name: recent.name });
  else await set(createBoardAtom, { dir: trimmed, name: "Untitled" });
});

export async function readBoard(dir: string, id: string): Promise<{ doc: BoardDoc; semantics: Semantics }> {
  const [doc, sem] = await Promise.all([window.store.read(docPath(dir, id)), window.store.read(semanticPath(dir, id))]);
  return { doc: migrateDoc(doc), semantics: sem ? migrateSemantics(sem) : emptySemantics() };
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function flushBoard(id: string) {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
  const b = liveBoards.get(id);
  if (!b) return;
  const a = b.api.getAppState();
  // Files are merged, never pruned, so an image deleted then restored from a revision still resolves.
  b.files = { ...b.files, ...b.api.getFiles() };
  const doc: BoardDoc = {
    schemaVersion: 1,
    elements: b.api.getSceneElementsIncludingDeleted().filter((e) => !e.isDeleted && !isPreview(e)),
    viewport: { scrollX: a.scrollX, scrollY: a.scrollY, zoom: a.zoom.value },
    files: b.files,
  };
  window.store.write(docPath(b.dir, b.id), doc);
  touchIndex(b.dir, b.id);
}

export function saveSemantics(b: LiveBoard) {
  window.store.write(semanticPath(b.dir, b.id), b.semantics);
}

export function scheduleSave(id: string) {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.set(id, setTimeout(() => flushBoard(id), 500));
}

function touchIndex(dir: string, id: string) {
  const store = getDefaultStore();
  const boards = store.get(boardsByDirAtom)[dir];
  if (!boards) return;
  const next = boards.map((b) => (b.id === id ? { ...b, updatedAt: Date.now() } : b));
  store.set(boardsByDirAtom, { ...store.get(boardsByDirAtom), [dir]: next });
  writeIndex(dir, next);
}

export function flushAllBoards() {
  for (const id of liveBoards.keys()) if (timers.has(id)) flushBoard(id);
}

export async function readRevisions(dir: string, id: string): Promise<Revision[]> {
  const raw = await window.store.read(revisionsPath(dir, id));
  return Array.isArray(raw?.revs) ? raw.revs : [];
}

export async function writeRevision(b: LiveBoard, name?: string) {
  const revs = await readRevisions(b.dir, b.id);
  const elements = b.api.getSceneElements().filter((e) => !isPreview(e));
  await window.store.write(revisionsPath(b.dir, b.id), { revs: pushRevision(revs, { ts: Date.now(), name, elements }) });
  b.dirtySinceRevision = false;
}

export async function restoreRevision(b: LiveBoard, name?: string) {
  const revs = await readRevisions(b.dir, b.id);
  const rev = name ? [...revs].reverse().find((r) => r.name === name) : revs[revs.length - 1];
  if (!rev) return false;
  await writeRevision(b, `before restore ${new Date().toLocaleString()}`);
  const { CaptureUpdateAction } = await import("@excalidraw/excalidraw");
  b.api.updateScene({ elements: rev.elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  return true;
}

let listening = false;
export function initWhiteboardListeners() {
  if (listening) return;
  listening = true;
  window.addEventListener("beforeunload", flushAllBoards);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushAllBoards();
  });
  setInterval(() => {
    for (const b of liveBoards.values()) if (b.dirtySinceRevision) writeRevision(b);
  }, 5 * 60_000);
}

export async function propose(b: LiveBoard, summary: string, ops: Op[]): Promise<Proposal> {
  const { showPreview } = await excalidraw();
  const p = buildProposal(summary, ops, b.api.getSceneElements());
  const store = getDefaultStore();
  store.set(proposalsAtom, { ...store.get(proposalsAtom), [b.id]: [...(store.get(proposalsAtom)[b.id] ?? []), p] });
  showPreview(b.api, p);
  return p;
}

async function dropProposal(b: LiveBoard, pid: string) {
  const { clearPreview } = await excalidraw();
  const store = getDefaultStore();
  store.set(proposalsAtom, { ...store.get(proposalsAtom), [b.id]: (store.get(proposalsAtom)[b.id] ?? []).filter((p) => p.id !== pid) });
  clearPreview(b.api, pid);
}

const record = (b: LiveBoard, o: Outcome) => {
  b.outcomes = [...b.outcomes, o].slice(-10);
};

export async function acceptProposal(b: LiveBoard, p: Proposal, chosen?: Set<number>): Promise<Outcome> {
  const { applyOps, clearPreview, showPreview } = await excalidraw();
  await dropProposal(b, p.id);
  const { apply, conflicts } = splitConflicts(p, b.api.getSceneElements(), chosen);
  if (apply.length) applyOps(b.api, apply);
  const outcome: Outcome = { proposalId: p.id, summary: p.summary, result: "accepted", applied: apply.length, conflicts: conflicts.map((c) => `${c.op.op}: ${c.reason}`), at: Date.now() };
  record(b, outcome);
  for (const other of getDefaultStore().get(proposalsAtom)[b.id] ?? []) {
    clearPreview(b.api, other.id);
    showPreview(b.api, other);
  }
  return outcome;
}

export async function rejectProposal(b: LiveBoard, p: Proposal): Promise<Outcome> {
  await dropProposal(b, p.id);
  const outcome: Outcome = { proposalId: p.id, summary: p.summary, result: "rejected", applied: 0, conflicts: [], at: Date.now() };
  record(b, outcome);
  return outcome;
}

// Into the claude Bolt is already hosting for this repo when there is one, else a fresh agent beside it.
export const sendBoardPromptAtom = atom(null, async (get, set, payload: { dir: string; prompt: string }) => {
  const active = get(activeSessionAtom);
  const host = get(hostTerminalAtom);
  if (active && host && trimSlash(active.cwd) === payload.dir) {
    window.pty.write(host.sessionId, bracketedPaste(payload.prompt) + "\r");
    return "session";
  }
  const sessionId = await set(openWorkspaceTerminalAtom, payload.dir);
  window.pty.write(sessionId, `${get(settingsAtom).agentCommand || "c"} ${shellQuote(payload.prompt)}\r`);
  return "new";
});
