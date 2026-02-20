import { atom } from "jotai";

export const hintModeActiveAtom = atom<boolean>(false);
export const hintFilterAtom = atom<string>("");

export const activateHintsAtom = atom(null, (_get, set) => {
  set(hintFilterAtom, "");
  set(hintModeActiveAtom, true);
});

export const deactivateHintsAtom = atom(null, (_get, set) => {
  set(hintModeActiveAtom, false);
  set(hintFilterAtom, "");
});
