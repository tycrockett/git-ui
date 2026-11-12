import { useMemo, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { selectAtom } from "jotai/utils";
import { termInfoAtom } from "../../stores/editorStore";
import { hubTargetsAtom } from "../../stores/fleetStore";
import { deleteNoteAtom, notesAtom } from "../../stores/notesStore";
import { getTerminal } from "../../services/terminalBuffer";

// Bolt notes under an omp terminal: one tile per note, newest edit first. A click pastes the
// note into this terminal's prompt without submitting it. The hover × deletes the file, on a
// second click: the first only arms it, since there is no undo.
// A note that @mentions this terminal (`@backend/k3f9`) or its workspace (`@backend`) is outlined
// and moved to the front, so the strip's clipping never hides it.
export function NotesStrip({ termId }: { termId: string }) {
  const isOmp = useAtomValue(termInfoAtom(termId))?.agent === "omp";
  const notes = useAtomValue(notesAtom);
  const deleteNote = useSetAtom(deleteNoteAtom);
  const [armed, setArmed] = useState<string | null>(null);
  const handle = useAtomValue(
    useMemo(
      () => selectAtom(hubTargetsAtom, (ts) => ts.find((t) => t.kind === "terminal" && t.members[0].sessionId === termId)?.handle ?? null),
      [termId],
    ),
  );
  const ordered = useMemo(() => {
    const mine = (m: string[]) => !!handle && (m.includes(handle) || m.includes(handle.split("/")[0]));
    const hits = notes.filter((n) => mine(n.mentions));
    return [...hits.map((n) => ({ n, hit: true })), ...notes.filter((n) => !hits.includes(n)).map((n) => ({ n, hit: false }))];
  }, [notes, handle]);
  if (!isOmp) return null;

  // xterm's paste, not a raw pty write: it brackets the text when omp asked for bracketed
  // paste, so a multi-line note lands in the editor instead of submitting at its first newline.
  const insert = async (path: string) => {
    const term = getTerminal(termId);
    if (!term) return;
    term.paste((await window.file.read(path)).replace(/\s+$/, ""));
    term.focus();
  };

  return (
    // One row of h-6 tiles: tiles that don't fit wrap onto a second row the strip clips,
    // so only whole tiles show and nothing scrolls.
    <div className="shrink-0 h-6 flex flex-wrap content-start gap-x-1.5 overflow-hidden">
      {notes.length === 0 ? (
        <span className="max-w-full h-6 leading-6 text-[11px] truncate" style={{ color: "var(--theme-fg-faint)" }}>
          No bolt notes yet. Ask omp to create a handoff note as a bolt note.
        </span>
      ) : (
        ordered.map(({ n, hit }) => (
          <div
            key={n.path}
            onMouseLeave={() => armed === n.path && setArmed(null)}
            className="group shrink-0 max-w-[180px] h-6 flex items-center rounded text-[11px]"
            style={{
              background: hit ? "color-mix(in srgb, var(--theme-accent) 18%, var(--theme-bg-surface))" : "var(--theme-bg-surface)",
              color: "var(--theme-fg)",
              boxShadow: hit ? "inset 0 0 0 1px var(--theme-accent)" : undefined,
            }}
          >
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void insert(n.path)}
              title={`${n.name}${n.from ? `\nfrom ${n.from}` : ""}${hit ? `\nmentions @${handle}` : ""}\nclick to insert`}
              className="min-w-0 h-full leading-6 pl-2 pr-1 truncate cursor-pointer"
            >
              {n.name}
            </button>
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => (armed === n.path ? (setArmed(null), void deleteNote(n.path)) : setArmed(n.path))}
              title={armed === n.path ? "click again to delete" : "delete note"}
              className={`shrink-0 h-full pr-2 pl-0.5 cursor-pointer ${armed === n.path ? "" : "hidden group-hover:block"}`}
              style={{ color: armed === n.path ? "var(--theme-error, #e06c75)" : "var(--theme-fg-faint)" }}
            >
              {armed === n.path ? "delete?" : "×"}
            </button>
          </div>
        ))
      )}
    </div>
  );
}
