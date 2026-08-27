import { atom } from "jotai";

export const hintModeActiveAtom = atom<boolean>(false);
export const hintFilterAtom = atom<string>("");
// One group only, labelled without its prefix -- a scoped pass is a single keystroke.
export const hintScopeAtom = atom<string | null>(null);

export const activateHintsAtom = atom(null, (_get, set, scope?: string | null) => {
  set(hintFilterAtom, "");
  set(hintScopeAtom, scope ?? null);
  set(hintModeActiveAtom, true);
});

export const deactivateHintsAtom = atom(null, (_get, set) => {
  set(hintModeActiveAtom, false);
  set(hintFilterAtom, "");
  set(hintScopeAtom, null);
});
