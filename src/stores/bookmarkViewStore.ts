import { atom } from "jotai";

export const bookmarkViewActiveAtom = atom<boolean>(false);
// The bookmark the browse started from — the breadcrumb never walks above it.
export const bookmarkViewRootAtom = atom<string | null>(null);
// null = showing the bookmark list rather than a directory.
export const bookmarkViewPathAtom = atom<string | null>(null);

export const openBookmarkViewAtom = atom(null, (_get, set, path?: string) => {
  set(bookmarkViewRootAtom, path ?? null);
  set(bookmarkViewPathAtom, path ?? null);
  set(bookmarkViewActiveAtom, true);
});

export const closeBookmarkViewAtom = atom(null, (_get, set) => {
  set(bookmarkViewActiveAtom, false);
  set(bookmarkViewRootAtom, null);
  set(bookmarkViewPathAtom, null);
});
