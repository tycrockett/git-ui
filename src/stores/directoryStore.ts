import { atom } from "jotai";

/**
 * Atom for managing the current working directory
 * Defaults to the current process working directory or empty string
 */
export const directoryAtom = atom<string>("");

/**
 * Derived atom for checking if a directory is set
 */
export const hasDirectoryAtom = atom((get) => {
  const dir = get(directoryAtom);
  return dir.length > 0;
});

export const settingsAtom = atom({});
