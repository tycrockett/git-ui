import { atom, getDefaultStore } from "jotai";

const MAX_MRU = 50;

export const mruListAtom = atom<string[]>([]);

// --- Persist MRU list ---

let mruSaveTimer: ReturnType<typeof setTimeout> | null = null;
let mruReady = false;

export function flushMruSave() {
  if (mruSaveTimer) clearTimeout(mruSaveTimer);
  mruSaveTimer = null;
  if (!mruReady) return;
  const store = getDefaultStore();
  const list = store.get(mruListAtom);
  window.store.write("mru.json", { files: list });
}

export function debouncedSaveMru() {
  if (!mruReady) return;
  if (mruSaveTimer) clearTimeout(mruSaveTimer);
  mruSaveTimer = setTimeout(flushMruSave, 500);
}

export function initMruListeners() {
  window.addEventListener("beforeunload", flushMruSave);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushMruSave();
  });
}

export const loadMruAtom = atom(null, async (_get, set) => {
  const saved = await window.store.read("mru.json");
  if (saved?.files?.length) {
    set(mruListAtom, saved.files.slice(0, MAX_MRU));
  }
  mruReady = true;
});

export const addToMruAtom = atom(null, (get, set, filePath: string) => {
  const list = get(mruListAtom);
  const filtered = list.filter((p) => p !== filePath);
  set(mruListAtom, [filePath, ...filtered].slice(0, MAX_MRU));
});
