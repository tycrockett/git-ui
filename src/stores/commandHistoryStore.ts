import { atom, getDefaultStore } from "jotai";

export const MAX_HISTORY = 200;

export const commandHistoryAtom = atom<string[]>([]);

export const pushHistory = (list: string[], entry: string) => {
  const trimmed = entry.trim();
  if (!trimmed) return list;
  return [trimmed, ...list.filter((c) => c !== trimmed)].slice(0, MAX_HISTORY);
};

// Newest first, so index 0 is the last command run.
export const matchHistory = (history: string[], prefix: string) =>
  prefix ? history.filter((c) => c.startsWith(prefix)) : history;

// -1 is the draft line the user was typing before they started walking back.
export const recallAt = (history: string[], prefix: string, index: number) => {
  const matches = matchHistory(history, prefix);
  if (index < 0 || matches.length === 0) return null;
  return matches[Math.min(index, matches.length - 1)] ?? null;
};

export const clampIndex = (history: string[], prefix: string, index: number) => {
  const matches = matchHistory(history, prefix);
  if (matches.length === 0) return -1;
  return Math.max(-1, Math.min(index, matches.length - 1));
};

// --- Persist command history ---

let historySaveTimer: ReturnType<typeof setTimeout> | null = null;
let historyReady = false;

export function flushCommandHistorySave() {
  if (historySaveTimer) clearTimeout(historySaveTimer);
  historySaveTimer = null;
  if (!historyReady) return;
  const store = getDefaultStore();
  const list = store.get(commandHistoryAtom);
  window.store.write("command-history.json", { commands: list });
}

export function debouncedSaveCommandHistory() {
  if (!historyReady) return;
  if (historySaveTimer) clearTimeout(historySaveTimer);
  historySaveTimer = setTimeout(flushCommandHistorySave, 500);
}

export function initCommandHistoryListeners() {
  window.addEventListener("beforeunload", flushCommandHistorySave);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushCommandHistorySave();
  });
}

export const loadCommandHistoryAtom = atom(null, async (_get, set) => {
  const saved = await window.store.read("command-history.json");
  if (saved?.commands?.length) {
    set(commandHistoryAtom, saved.commands.slice(0, MAX_HISTORY));
  }
  historyReady = true;
});

export const addToCommandHistoryAtom = atom(null, (get, set, command: string) => {
  const next = pushHistory(get(commandHistoryAtom), command);
  if (next !== get(commandHistoryAtom)) set(commandHistoryAtom, next);
});
