import { atom, type Getter, type Setter } from "jotai";
import {
  openWorkspaceTerminalAtom,
  terminalStatusAtom,
  terminalsByWorkspaceAtom,
  type TermInfo,
} from "./editorStore";

// Two senders aimed at one terminal used to interleave mid-prompt, so writes queue
// per session rather than racing.
const writeQueues = new Map<string, Promise<unknown>>();

export function queueWrite(sessionId: string, data: string, delayMs = 0): Promise<void> {
  const next = (writeQueues.get(sessionId) ?? Promise.resolve())
    .catch(() => {})
    .then(() => delayMs && new Promise((r) => setTimeout(r, delayMs)))
    .then(() => window.pty.write(sessionId, data));
  writeQueues.set(sessionId, next);
  return next.then(() => {});
}

const PASTE_SETTLE_MS = 150;

// A raw newline submits mid-message, and an Enter in the same write as a paste is swallowed into it.
export function queueSubmit(sessionId: string, text: string): Promise<void> {
  const pasted = text.startsWith("\x1b[200~");
  if (!pasted && !text.includes("\n")) return queueWrite(sessionId, text + "\r");
  void queueWrite(sessionId, pasted ? text : `\x1b[200~${text}\x1b[201~`);
  return queueWrite(sessionId, "\r", PASTE_SETTLE_MS);
}

// Most recently active first. Tab order is creation order, so the untouched list puts
// the oldest terminal at index 0 -- which is how a dispatch ended up in a stale session
// instead of the one being used. A terminal that has never printed has no timestamp, so
// it falls back to the newer position, the other reading of "the last one I opened".
export function byRecency<T extends { sessionId: string }>(
  terms: T[],
  status: Record<string, { lastOutputAt?: number } | undefined>,
): T[] {
  return terms
    .map((t, i) => ({ t, i }))
    .sort(
      (a, b) =>
        (status[b.t.sessionId]?.lastOutputAt ?? 0) - (status[a.t.sessionId]?.lastOutputAt ?? 0) ||
        b.i - a.i,
    )
    .map((x) => x.t);
}

export type Readiness = "ready" | "busy" | "blocked" | "gone";

// A terminal takes typed input at a prompt -- either the shell's or claude's. pty:status
// reports claude parked at its own prompt as `working` with a claudePid; `claude` means
// actively streaming, where a send would land mid-turn. `working` with no claudePid is
// some other foreground job, which owns the keyboard.
export const readiness = (info: TermInfo | undefined): Readiness =>
  !info
    ? "gone"
    : info.needsInput
      ? "blocked"
      : info.status === "idle" || (info.status === "working" && info.claudePid)
        ? "ready"
        : "busy";

export const selectedTerminalsAtom = atom<string[]>([]);

// Workspaces picked while they had no terminal to pick. A send spawns one and queues
// behind it, so a tab with nothing running is still reachable by a fan-out.
export const selectedWorkspacesAtom = atom<string[]>([]);

export const toggleTerminalAtom = atom(null, (get, set, sessionId: string) => {
  const cur = get(selectedTerminalsAtom);
  set(
    selectedTerminalsAtom,
    cur.includes(sessionId) ? cur.filter((s) => s !== sessionId) : [...cur, sessionId],
  );
});

// A workspace that has terminals resolves to them rather than standing for itself: the
// chips light up, so what a send will reach is visible and any one can be dropped first.
// That is also why there is no "which terminal did you mean" prompt any more.
export const toggleWorkspaceAtom = atom(null, (get, set, path: string) => {
  const ids = (get(terminalsByWorkspaceAtom)[path] || []).map((t) => t.sessionId);
  if (ids.length === 0) {
    const cur = get(selectedWorkspacesAtom);
    set(selectedWorkspacesAtom, cur.includes(path) ? cur.filter((p) => p !== path) : [...cur, path]);
    return;
  }
  const cur = get(selectedTerminalsAtom);
  set(
    selectedTerminalsAtom,
    ids.every((id) => cur.includes(id))
      ? cur.filter((id) => !ids.includes(id))
      : [...new Set([...cur, ...ids])],
  );
});

export const clearSelectionAtom = atom(null, (_get, set) => {
  set(selectedTerminalsAtom, []);
  set(selectedWorkspacesAtom, []);
});

// Text a terminal was not ready for when you sent it. It takes it on reaching a prompt,
// so one send reaches a fleet in mixed states without you waiting on the slowest.
export const pendingSendsAtom = atom<Record<string, string[]>>({});

// What a send would actually reach. A path picked while empty may have gained a terminal
// since, so the selection is resolved here rather than trusted as it was at click time --
// and the bar counts off the same answer the send acts on.
export const sendTargetsAtom = atom((get) => {
  const byWs = get(terminalsByWorkspaceAtom);
  const ids = new Set(get(selectedTerminalsAtom));
  const spawn: string[] = [];
  for (const p of get(selectedWorkspacesAtom)) {
    const found = (byWs[p] || []).map((t) => t.sessionId);
    if (found.length) found.forEach((id) => ids.add(id));
    else spawn.push(p);
  }
  return { ids: [...ids], spawn };
});

// One place decides write-now vs queue, for both the fan-out bar and a page's own input.
export function dispatchToTerminals(get: Getter, set: Setter, ids: string[], text: string) {
  const status = get(terminalStatusAtom);
  const pend = { ...get(pendingSendsAtom) };
  for (const sessionId of ids) {
    // Anything already queued here goes first, or a second send would jump the line.
    if (readiness(status[sessionId]) === "ready" && !pend[sessionId]?.length) {
      void queueSubmit(sessionId, text);
    } else {
      pend[sessionId] = [...(pend[sessionId] ?? []), text];
    }
  }
  set(pendingSendsAtom, pend);
}

export const sendToTerminalAtom = atom(null, (get, set, p: { sessionId: string; text: string }) =>
  dispatchToTerminals(get, set, [p.sessionId], p.text),
);

// Returns every session reached, spawned ones included -- a fleet page freezes that list.
export const sendToSelectedAtom = atom(null, async (get, set, text: string): Promise<string[]> => {
  const { ids: targets, spawn: toSpawn } = get(sendTargetsAtom);
  dispatchToTerminals(get, set, targets, text);
  const reached = [...targets];

  for (const p of toSpawn) {
    let sessionId;
    try {
      sessionId = await set(openWorkspaceTerminalAtom, p);
    } catch {
      // Left selected and nothing queued, so a failed spawn is visible rather than silent.
      continue;
    }
    // A shell that just started has no prompt yet, so it always goes through the queue.
    const q = get(pendingSendsAtom);
    set(pendingSendsAtom, { ...q, [sessionId]: [...(q[sessionId] ?? []), text] });
    // Address the terminal from now on, or the next send would spawn a second one.
    set(selectedWorkspacesAtom, get(selectedWorkspacesAtom).filter((x) => x !== p));
    set(selectedTerminalsAtom, [...new Set([...get(selectedTerminalsAtom), sessionId])]);
    reached.push(sessionId);
  }
  return reached;
});

export const clearPendingAtom = atom(null, (_get, set) => set(pendingSendsAtom, {}));

// Driven by the pty:status poll rather than a timer of its own -- readiness only ever
// changes when that lands.
const everSeen = new Set<string>();

export const drainPendingAtom = atom(null, (get, set) => {
  const pend = get(pendingSendsAtom);
  const ids = Object.keys(pend);
  if (!ids.length) return;
  const status = get(terminalStatusAtom);
  for (const id of Object.keys(status)) everSeen.add(id);
  const next: Record<string, string[]> = {};
  let changed = false;
  for (const id of ids) {
    const queue = pend[id];
    const state = readiness(status[id]);
    // A session absent from the poll has closed -- unless it has never appeared in one,
    // which is a terminal still starting up, not a terminal that went away.
    if (!queue?.length || (state === "gone" && everSeen.has(id))) {
      changed = true;
      continue;
    }
    if (state === "gone") {
      next[id] = queue;
      continue;
    }
    if (state !== "ready") {
      next[id] = queue;
      continue;
    }
    // ponytail: one line per poll -- the prompt has to come back before the next can be
    // typed, and the poll is the only evidence that it has.
    void queueSubmit(id, queue[0]);
    changed = true;
    if (queue.length > 1) next[id] = queue.slice(1);
  }
  if (changed) set(pendingSendsAtom, next);
});
