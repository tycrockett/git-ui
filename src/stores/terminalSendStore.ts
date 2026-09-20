import { atom } from "jotai";
import { terminalStatusAtom, type TermInfo } from "./editorStore";

// Two senders aimed at one terminal used to interleave mid-prompt, so writes queue
// per session rather than racing.
const writeQueues = new Map<string, Promise<unknown>>();

export function queueWrite(sessionId: string, data: string): Promise<void> {
  const next = (writeQueues.get(sessionId) ?? Promise.resolve())
    .catch(() => {})
    .then(() => window.pty.write(sessionId, data));
  writeQueues.set(sessionId, next);
  return next.then(() => {});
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

export const toggleTerminalAtom = atom(null, (get, set, sessionId: string) => {
  const cur = get(selectedTerminalsAtom);
  set(
    selectedTerminalsAtom,
    cur.includes(sessionId) ? cur.filter((s) => s !== sessionId) : [...cur, sessionId],
  );
});

// Text a terminal was not ready for when you sent it. It takes it on reaching a prompt,
// so one send reaches a fleet in mixed states without you waiting on the slowest.
export const pendingSendsAtom = atom<Record<string, string[]>>({});

export const sendToSelectedAtom = atom(null, (get, set, text: string) => {
  const status = get(terminalStatusAtom);
  const pend = { ...get(pendingSendsAtom) };
  for (const sessionId of get(selectedTerminalsAtom)) {
    // Anything already queued here goes first, or a second send would jump the line.
    if (readiness(status[sessionId]) === "ready" && !pend[sessionId]?.length) {
      void queueWrite(sessionId, text + "\r");
    } else {
      pend[sessionId] = [...(pend[sessionId] ?? []), text];
    }
  }
  set(pendingSendsAtom, pend);
});

export const clearPendingAtom = atom(null, (_get, set) => set(pendingSendsAtom, {}));

// Driven by the pty:status poll rather than a timer of its own -- readiness only ever
// changes when that lands.
export const drainPendingAtom = atom(null, (get, set) => {
  const pend = get(pendingSendsAtom);
  const ids = Object.keys(pend);
  if (!ids.length) return;
  const status = get(terminalStatusAtom);
  const next: Record<string, string[]> = {};
  let changed = false;
  for (const id of ids) {
    const queue = pend[id];
    const state = readiness(status[id]);
    if (!queue?.length || state === "gone") {
      changed = true;
      continue;
    }
    if (state !== "ready") {
      next[id] = queue;
      continue;
    }
    // ponytail: one line per poll -- the prompt has to come back before the next can be
    // typed, and the poll is the only evidence that it has.
    void queueWrite(id, queue[0] + "\r");
    changed = true;
    if (queue.length > 1) next[id] = queue.slice(1);
  }
  if (changed) set(pendingSendsAtom, next);
});
