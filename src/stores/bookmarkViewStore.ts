import { atom } from "jotai";

export const bookmarkViewActiveAtom = atom<boolean>(false);

export const openBookmarkViewAtom = atom(null, (_get, set) => {
  set(bookmarkViewActiveAtom, true);
});

export const closeBookmarkViewAtom = atom(null, (_get, set) => {
  set(bookmarkViewActiveAtom, false);
});
