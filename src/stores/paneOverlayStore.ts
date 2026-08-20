import { atom } from "jotai";

export const paneOverlayActiveAtom = atom<boolean>(false);

export const activatePaneOverlayAtom = atom(null, (_get, set) => {
  set(paneOverlayActiveAtom, true);
});

export const deactivatePaneOverlayAtom = atom(null, (_get, set) => {
  set(paneOverlayActiveAtom, false);
});
