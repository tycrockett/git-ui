import { atom } from "jotai";

// Bolt notes: .md files in one folder under Bolt's data dir, shared by every terminal.
// Agents write them through the saveNote MCP tool; anything dropped in by hand counts too.
export type Note = { name: string; path: string; mtimeMs: number };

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
  const notes = await Promise.all(
    files.map(async (e) => {
      const path = `${root}/${e.name}`;
      const st = await window.file.stat(path);
      return st.exists && st.isFile ? { name: e.name.slice(0, -".md".length), path, mtimeMs: st.mtimeMs } : null;
    }),
  );
  const next = notes.filter((n): n is Note => !!n).sort((a, b) => b.mtimeMs - a.mtimeMs);
  const prev = get(notesAtom);
  const unchanged = prev.length === next.length && prev.every((n, i) => n.path === next[i].path && n.mtimeMs === next[i].mtimeMs);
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

export async function writeNote(fileName: string, text: string): Promise<string> {
  const root = await notesDir();
  await window.file.mkdir(root);
  const path = `${root}/${fileName}`;
  await window.file.write(path, text.endsWith("\n") ? text : `${text}\n`);
  return path;
}
