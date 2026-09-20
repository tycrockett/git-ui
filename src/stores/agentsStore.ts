import { atom } from "jotai";
import {
  openWorkspaceTerminalAtom,
  terminalStatusAtom,
  terminalsByWorkspaceAtom,
} from "./editorStore";
import { bookmarkViewActiveAtom } from "./bookmarkViewStore";
import { parseSubmission, resolveMention, type Target } from "../services/agents/mentions";

export const agentsViewActiveAtom = atom<boolean>(false);

// Both pages stand where the editor does, so opening one puts the other away.
export const openAgentsViewAtom = atom(null, (_get, set) => {
  set(bookmarkViewActiveAtom, false);
  set(agentsViewActiveAtom, true);
});

export const closeAgentsViewAtom = atom(null, (_get, set) => {
  set(agentsViewActiveAtom, false);
});

// --- Cards -----------------------------------------------------------

export type TerminalChoice = { sessionId: string; label: string };

export type CardEntry =
  | { kind: "text"; text: string }
  | { kind: "tool"; id: string; name: string; input: string; result?: string; failed?: boolean }
  | { kind: "dispatch"; path: string; name: string; sessionId: string | null; error?: string }
  // More than one terminal and none named: the user picks rather than Bolt guessing.
  | {
      kind: "choose";
      path: string;
      name: string;
      command: string;
      options: TerminalChoice[];
      chosen?: string;
    };

export type TurnStatus = "running" | "done" | "error";

// One question and its answer. A card is the thread of them: asking a second thing
// appends rather than replacing, so the card keeps what it already told you.
export type Turn = {
  prompt: string;
  entries: CardEntry[];
  status: TurnStatus;
  error: string | null;
  at: number;
};

export type Card = {
  id: string;
  directory: string;
  targets: Target[];
  direct: boolean;
  // The claude session this card resumes. Captured from the first run's init event,
  // and shared by every turn -- it is what --resume keys on.
  sessionId: string | null;
  turns: Turn[];
};

export const newTurn = (prompt: string): Turn => ({
  prompt,
  entries: [],
  status: "running",
  error: null,
  at: Date.now(),
});

export const lastTurn = (card: Card): Turn | undefined => card.turns[card.turns.length - 1];

export const cardsAtom = atom<Card[]>([]);

// False until the read lands. The mount-time save effect fires before the awaited
// read returns, and without this it writes an empty list over the stored one.
export const cardsLoadedAtom = atom(false);

// The unsent message. An atom rather than component state because the page is
// unmounted outright while it is closed, and a draft should survive looking away.
export const draftAtom = atom<string>("");

// Which card the input bar is addressing. null = the next submission starts a new one.
export const selectedCardAtom = atom<string | null>(null);

const STORE = "agents.json";

// Cards written before a card became a thread carry prompt/entries and no turns.
const asThread = (c: any): Card =>
  Array.isArray(c?.turns)
    ? c
    : {
        id: c.id,
        directory: c.directory,
        targets: c.targets || [],
        direct: !!c.direct,
        sessionId: c.sessionId ?? null,
        turns: [
          {
            prompt: c.prompt || "",
            entries: c.entries || [],
            status: c.status === "error" ? "error" : "done",
            error: c.error ?? null,
            at: c.at || Date.now(),
          },
        ],
      };

// The hub spans workspaces -- it exists to reach *other* worktrees -- so its history is
// one list. It used to be keyed by settings.directory, which meant leaving the page and
// coming back under another workspace showed that workspace's empty list and read as
// everything having been thrown away. Records in the old shape are flattened, not lost.
const asList = (raw: unknown): Card[] => {
  if (Array.isArray(raw)) return raw.map(asThread);
  if (!raw || typeof raw !== "object") return [];
  return Object.values(raw as Record<string, any[]>)
    .flatMap((cards) => (Array.isArray(cards) ? cards : []))
    .map(asThread)
    .sort((a, b) => (a.turns[0]?.at ?? 0) - (b.turns[0]?.at ?? 0));
};

export const loadCardsAtom = atom(null, async (_get, set) => {
  set(cardsAtom, asList(await window.store.read(STORE)));
  set(cardsLoadedAtom, true);
});

export const saveCardsAtom = atom(null, (get) => {
  if (!get(cardsLoadedAtom)) return;
  void window.store.write(
    STORE,
    get(cardsAtom).map((c) => ({
      ...c,
      // A turn reloaded from disk is never mid-flight: the process died with the window.
      turns: c.turns.map((t) => (t.status === "running" ? { ...t, status: "done" as const } : t)),
    })),
  );
});

export const removeCardAtom = atom(null, (get, set, id: string) => {
  set(cardsAtom, get(cardsAtom).filter((c) => c.id !== id));
  // The bar would otherwise be addressing a card that is gone.
  if (get(selectedCardAtom) === id) set(selectedCardAtom, null);
});

export const updateCardAtom = atom(
  null,
  (get, set, { id, change }: { id: string; change: (c: Card) => Card }) => {
    set(
      cardsAtom,
      get(cardsAtom).map((c) => (c.id === id ? change(c) : c)),
    );
  },
);

// Everything streaming into a card lands on the turn in flight, which is the last one.
export const updateTurnAtom = atom(
  null,
  (_get, set, { id, change }: { id: string; change: (t: Turn) => Turn }) => {
    set(updateCardAtom, {
      id,
      change: (c) =>
        c.turns.length
          ? { ...c, turns: [...c.turns.slice(0, -1), change(c.turns[c.turns.length - 1])] }
          : c,
    });
  },
);

// --- Dispatch --------------------------------------------------------

// Two cards aimed at one terminal used to interleave mid-prompt, so writes queue
// per session rather than racing.
const writeQueues = new Map<string, Promise<unknown>>();

export function queueWrite(sessionId: string, data: string): Promise<void> {
  const next = (writeQueues.get(sessionId) ?? Promise.resolve())
    .catch(() => {})
    .then(() => window.pty.write(sessionId, data));
  writeQueues.set(sessionId, next);
  return next.then(() => {});
}

export { parseSubmission, resolveMention };
export type { Mention, Parsed, Target } from "../services/agents/mentions";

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

// The terminals already running in a workspace, with a label worth choosing between.
export const terminalsInAtom = atom((get) => (path: string): TerminalChoice[] => {
  const status = get(terminalStatusAtom);
  return byRecency(get(terminalsByWorkspaceAtom)[path] || [], status).map((t) => {
    const info = status[t.sessionId];
    return {
      sessionId: t.sessionId,
      label:
        [t.name, info?.label?.trim()].filter(Boolean).join(" · ") ||
        (info?.status === "claude" ? "claude working" : info?.status === "working" ? "working" : "idle"),
    };
  });
});

// `@target /command` — into the terminal that is already there. Spawning a second one
// beside a running session is what this used to do, and it is never what was meant.
export const runDirectAtom = atom(
  null,
  async (get, set, { cardId, targets, command }: { cardId: string; targets: Target[]; command: string }) => {
    const add = (entry: CardEntry) =>
      set(updateTurnAtom, { id: cardId, change: (t) => ({ ...t, entries: [...t.entries, entry] }) });

    for (const target of targets) {
      const open = get(terminalsInAtom)(target.path);

      // Two or more and nothing says which: ask instead of guessing or spawning.
      if (open.length > 1) {
        add({ kind: "choose", path: target.path, name: target.name, command, options: open });
        continue;
      }

      try {
        const sessionId = open.length === 1 ? open[0].sessionId : await set(openWorkspaceTerminalAtom, target.path);
        await queueWrite(sessionId, command + "\r");
        add({ kind: "dispatch", path: target.path, name: target.name, sessionId });
      } catch (err: any) {
        add({
          kind: "dispatch",
          path: target.path,
          name: target.name,
          sessionId: null,
          error: err?.message || "Could not open a terminal there.",
        });
      }
    }
    set(updateTurnAtom, { id: cardId, change: (t) => ({ ...t, status: "done" }) });
  },
);

// The click that settles a `choose` entry.
export const chooseTerminalAtom = atom(
  null,
  async (
    _get,
    set,
    { cardId, turnIndex, entryIndex, sessionId }: { cardId: string; turnIndex: number; entryIndex: number; sessionId: string },
  ) => {
    let command = "";
    set(updateCardAtom, {
      id: cardId,
      change: (c) => ({
        ...c,
        turns: c.turns.map((t, ti) =>
          ti !== turnIndex
            ? t
            : {
                ...t,
                entries: t.entries.map((e, ei) => {
                  if (ei !== entryIndex || e.kind !== "choose") return e;
                  command = e.command;
                  return { ...e, chosen: sessionId };
                }),
              },
        ),
      }),
    });
    if (command) await queueWrite(sessionId, command + "\r");
  },
);
