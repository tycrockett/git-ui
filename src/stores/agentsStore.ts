import { atom } from "jotai";
import { openWorkspaceTerminalAtom } from "./editorStore";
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

export type CardEntry =
  | { kind: "text"; text: string }
  | { kind: "tool"; id: string; name: string; input: string; result?: string; failed?: boolean }
  | { kind: "dispatch"; path: string; name: string; sessionId: string | null; error?: string };

export type Card = {
  id: string;
  directory: string;
  prompt: string;
  targets: Target[];
  direct: boolean;
  // The claude session this card resumes. Captured from the first run's init event.
  sessionId: string | null;
  entries: CardEntry[];
  status: "running" | "done" | "error";
  error: string | null;
  at: number;
};

export const cardsAtom = atom<Card[]>([]);

// Which directory the cards currently in memory belong to. null until a load lands.
// Without it the save races: the page mounts with an empty cardsAtom and fires its
// save effect before the awaited read returns, blanking the stored record -- and on a
// workspace switch it would write the outgoing directory's cards under the incoming
// one. A write only happens once this agrees with the directory being saved.
export const cardsDirAtom = atom<string | null>(null);

// The unsent message. An atom rather than component state because the page is
// unmounted outright while it is closed, and a draft should survive looking away.
export const draftAtom = atom<string>("");

// Which card the input bar is addressing. null = the next submission starts a new one.
export const selectedCardAtom = atom<string | null>(null);

const STORE = "agents.json";

type Saved = Record<string, Card[]>;

let saved: Saved = {};

export const loadCardsAtom = atom(null, async (_get, set, directory: string) => {
  const raw = (await window.store.read(STORE)) as Saved | null;
  saved = raw && typeof raw === "object" ? raw : {};
  set(cardsAtom, saved[directory] || []);
  set(cardsDirAtom, directory);
});

// Cards are per directory, so a second project's page never shows this one's threads.
export const saveCardsAtom = atom(null, (get, _set, directory: string) => {
  if (get(cardsDirAtom) !== directory) return;
  saved[directory] = get(cardsAtom).map((c) =>
    // A card reloaded from disk is never mid-flight: the process died with the window.
    c.status === "running" ? { ...c, status: "done" as const } : c,
  );
  void window.store.write(STORE, saved);
});

// What is on disk for a directory, for the check to read back.
export const storedCards = (directory: string): Card[] | undefined => saved[directory];

export const updateCardAtom = atom(
  null,
  (get, set, { id, change }: { id: string; change: (c: Card) => Card }) => {
    set(
      cardsAtom,
      get(cardsAtom).map((c) => (c.id === id ? change(c) : c)),
    );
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

// `@target /command` — straight into each target's terminal, no session in between.
export const runDirectAtom = atom(
  null,
  async (_get, set, { cardId, targets, command }: { cardId: string; targets: Target[]; command: string }) => {
    for (const target of targets) {
      let entry: CardEntry;
      try {
        const sessionId = await set(openWorkspaceTerminalAtom, target.path);
        await queueWrite(sessionId, command + "\r");
        entry = { kind: "dispatch", path: target.path, name: target.name, sessionId };
      } catch (err: any) {
        entry = {
          kind: "dispatch",
          path: target.path,
          name: target.name,
          sessionId: null,
          error: err?.message || "Could not open a terminal there.",
        };
      }
      set(updateCardAtom, {
        id: cardId,
        change: (c) => ({ ...c, entries: [...c.entries, entry] }),
      });
    }
    set(updateCardAtom, { id: cardId, change: (c) => ({ ...c, status: "done" }) });
  },
);
