import { atom } from "jotai";

// Bolt notes: .md files in one folder under Bolt's data dir, shared by every terminal.
// Agents write them through the saveNote MCP tool; anything dropped in by hand counts too.
// mentions are the @handles in the text (fleetStore's hubTargetsAtom names them): a note
// mentioning a terminal, or the workspace it is in, is highlighted under that terminal.
// from is the signature saveNote appends: who wrote it, as `@handle · repo (branch)`.
export type Note = { name: string; path: string; mtimeMs: number; mentions: string[]; from: string | null };

// `@backend` or `@backend/k3f9`, lowercased. Not an email's `a@b`, nor a path's `.../@scope`.
export function noteMentions(text: string): string[] {
  const found = text.matchAll(/(?<![\w.@/])@([a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)?)/gi);
  return [...new Set([...found].map((m) => m[1].toLowerCase()))];
}

// The signature is the file's last line, so it is pasted with the note and the receiving
// session knows who to answer. Its own @handle is the sender, never a mention.
const SIGNATURE = /\n*— from (.+?)\s*$/;

export function splitSignature(text: string): { body: string; from: string | null } {
  const m = SIGNATURE.exec(text);
  return m ? { body: text.slice(0, m.index), from: m[1] } : { body: text, from: null };
}

// Re-signing an edited note replaces its old signature rather than stacking a second one.
export function signNote(text: string, from: string | null): string {
  const { body } = splitSignature(text.trimEnd());
  return from ? `${body.trimEnd()}\n\n— from ${from}\n` : `${body.trimEnd()}\n`;
}

let dir: Promise<string> | null = null;
// Not "notes": that folder already holds the per-project notes (notesCommand, ChangesTab).
export const notesDir = (): Promise<string> => (dir ??= window.store.path("bolt-notes"));

// Newest edit first.
export const notesAtom = atom<Note[]>([]);

export const refreshNotesAtom = atom(null, async (get, set) => {
  const root = await notesDir();
  let entries: { name: string; isDirectory: boolean }[];
  try {
    entries = await window.file.readdir(root);
  } catch {
    entries = []; // no folder until the first note is saved
  }
  const files = entries.filter((e) => !e.isDirectory && !e.name.startsWith(".") && e.name.endsWith(".md"));
  const prev = get(notesAtom);
  const known = new Map(prev.map((n) => [n.path, n]));
  const notes = await Promise.all(
    files.map(async (e): Promise<Note | null> => {
      const path = `${root}/${e.name}`;
      const st = await window.file.stat(path);
      if (!st.exists || !st.isFile) return null;
      // The text is only re-read for its mentions and signature when the file changed.
      const hit = known.get(path);
      if (hit?.mtimeMs === st.mtimeMs) return hit;
      const { body, from } = splitSignature(await window.file.read(path).catch(() => ""));
      return { name: e.name.slice(0, -".md".length), path, mtimeMs: st.mtimeMs, mentions: noteMentions(body), from };
    }),
  );
  const next = notes.filter((n): n is Note => !!n).sort((a, b) => b.mtimeMs - a.mtimeMs);
  const unchanged = prev.length === next.length && prev.every((n, i) => n === next[i]);
  if (!unchanged) set(notesAtom, next);
});

export const deleteNoteAtom = atom(null, async (_get, set, path: string) => {
  await window.file.delete(path);
  await set(refreshNotesAtom);
});

// The name is the file's: one path segment, always .md. A name that already exists is
// replaced, which is how a note is edited.
export function noteFileName(name: string): string | null {
  const base = name
    .replace(/\.md$/i, "")
    .replace(/[/\\:\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 80)
    .trim();
  return base ? `${base}.md` : null;
}

export async function writeNote(fileName: string, text: string, from: string | null): Promise<string> {
  const root = await notesDir();
  await window.file.mkdir(root);
  const path = `${root}/${fileName}`;
  await window.file.write(path, signNote(text, from));
  return path;
}
