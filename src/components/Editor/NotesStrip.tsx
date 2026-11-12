import { useAtomValue } from "jotai";
import { termInfoAtom } from "../../stores/editorStore";
import { notesAtom } from "../../stores/notesStore";
import { getTerminal } from "../../services/terminalBuffer";

// Bolt notes under an omp terminal: one tile per note, newest edit first. A click pastes the
// note into this terminal's prompt without submitting it.
export function NotesStrip({ termId }: { termId: string }) {
  const isOmp = useAtomValue(termInfoAtom(termId))?.agent === "omp";
  const notes = useAtomValue(notesAtom);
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
    <div
      className="shrink-0 flex items-center gap-1.5 px-2 h-9 overflow-x-auto"
      style={{ background: "var(--theme-bg)", borderTop: "1px solid color-mix(in srgb, var(--theme-fg) 9%, transparent)" }}
    >
      {notes.length === 0 ? (
        <span className="text-[11px] whitespace-nowrap" style={{ color: "var(--theme-fg-faint)" }}>
          No bolt notes yet. Ask omp to create a handoff note as a bolt note.
        </span>
      ) : (
        notes.map((n) => (
          <button
            key={n.path}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void insert(n.path)}
            title={`${n.name}\nclick to insert`}
            className="shrink-0 max-w-[180px] px-2 py-0.5 rounded text-[11px] truncate cursor-pointer"
            style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)" }}
          >
            {n.name}
          </button>
        ))
      )}
    </div>
  );
}
