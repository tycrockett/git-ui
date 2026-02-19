import { atom } from "jotai";

export type Snippet = {
  prefix: string;
  body: string | string[];
  description?: string;
  scope?: string; // comma-separated language IDs
};

export type SnippetFile = Record<string, Snippet>;

export const snippetsAtom = atom<SnippetFile>({});

export const loadSnippetsAtom = atom(null, async (_get, set) => {
  try {
    const data = await window.store.read("snippets.json");
    if (data && typeof data === "object") {
      set(snippetsAtom, data as SnippetFile);
    }
  } catch {
    // No snippets file yet
  }
});
