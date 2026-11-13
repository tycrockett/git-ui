import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAtomValue, useSetAtom } from "jotai";
import { selectAtom } from "jotai/utils";
import { openFileAtom, termInfoAtom } from "../../stores/editorStore";
import { hubTargetsAtom } from "../../stores/fleetStore";
import { deleteNoteAtom, notesAtom } from "../../stores/notesStore";
import { getTerminal } from "../../services/terminalBuffer";

const BUBBLE_WIDTH = 140;

// Bolt notes under an omp terminal: one tile per note, newest edit first. A click opens a bubble
// above the tile: inject and remove, inject, open, remove. Inject pastes the note into this
// terminal's prompt without submitting it. Remove deletes the file with no undo; picking it from
// the bubble is the second, deliberate click.
// A note that @mentions this terminal (`@backend/k3f9`) or its workspace (`@backend`) is outlined
// and moved to the front, so the strip's clipping never hides it.
export function NotesStrip({ termId }: { termId: string }) {
  const isOmp = useAtomValue(termInfoAtom(termId))?.agent === "omp";
  const notes = useAtomValue(notesAtom);
  const deleteNote = useSetAtom(deleteNoteAtom);
  const openFile = useSetAtom(openFileAtom);
  // The strip clips overflow, so the bubble is portaled and placed from the tile's rect: `left`
  // keeps it on screen, `tail` points its arrow at the tile even when `left` was clamped.
  const [menu, setMenu] = useState<{ path: string; anchor: HTMLElement; left: number; bottom: number; tail: number } | null>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    if (!menu) return;
    // The anchor tile is exempt so its own click toggles the bubble shut instead of reopening it.
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!bubbleRef.current?.contains(t) && !menu.anchor.contains(t)) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    const close = () => setMenu(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [menu]);

  // A note deleted underneath the open bubble (another session, the poll) takes the bubble with it.
  const menuNote = menu && notes.find((n) => n.path === menu.path);
  if (!isOmp || notes.length === 0) return null;

  // xterm's paste, not a raw pty write: it brackets the text when omp asked for bracketed
  // paste, so a multi-line note lands in the editor instead of submitting at its first newline.
  const inject = async (path: string) => {
    const term = getTerminal(termId);
    if (!term) return false;
    term.paste((await window.file.read(path)).replace(/\s+$/, ""));
    term.focus();
    return true;
  };

  const actions: { label: string; danger?: boolean; run: (path: string) => unknown }[] = [
    { label: "Inject and remove", run: async (p) => (await inject(p)) && deleteNote(p) },
    { label: "Inject", run: inject },
    { label: "Open", run: (p) => openFile(p) },
    { label: "Remove", danger: true, run: (p) => deleteNote(p) },
  ];

  return (
    // One row of h-6 tiles: tiles that don't fit wrap onto a second row the strip clips,
    // so only whole tiles show and nothing scrolls.
    <div className="shrink-0 h-6 flex flex-wrap content-start gap-x-1.5 overflow-hidden">
      {ordered.map(({ n, hit }) => {
        const open = menu?.path === n.path;
        return (
          <button
            key={n.path}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              if (open) return setMenu(null);
              const r = e.currentTarget.getBoundingClientRect();
              const left = Math.max(4, Math.min(r.left, window.innerWidth - BUBBLE_WIDTH - 4));
              const tail = Math.min(Math.max(r.left + Math.min(r.width / 2, 20) - left - 4, 8), BUBBLE_WIDTH - 16);
              setMenu({ path: n.path, anchor: e.currentTarget, left, bottom: window.innerHeight - r.top + 8, tail });
            }}
            title={`${n.name}${n.from ? `\nfrom ${n.from}` : ""}${hit ? `\nmentions @${handle}` : ""}`}
            className="shrink-0 max-w-[180px] h-6 leading-6 px-2 rounded text-[11px] truncate cursor-pointer"
            style={{
              background: hit || open ? "color-mix(in srgb, var(--theme-accent) 18%, var(--theme-bg-surface))" : "var(--theme-bg-surface)",
              color: "var(--theme-fg)",
              boxShadow: hit ? "inset 0 0 0 1px var(--theme-accent)" : undefined,
            }}
          >
            {n.name}
          </button>
        );
      })}
      {menu && menuNote && createPortal(
        <div
          ref={bubbleRef}
          className="fixed z-50 rounded-md shadow-lg py-1 text-[12px] dropdown-animate-in"
          style={{
            left: menu.left,
            bottom: menu.bottom,
            width: BUBBLE_WIDTH,
            background: "var(--theme-bg-widget)",
            border: "1px solid var(--theme-border)",
          }}
        >
          {actions.map((a) => (
            <button
              key={a.label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setMenu(null);
                void a.run(menuNote.path);
              }}
              className="block w-full text-left px-3 py-1 cursor-pointer hover:bg-[var(--theme-bg-hover)]"
              style={{ color: a.danger ? "var(--theme-error, #e06c75)" : "var(--theme-fg)" }}
            >
              {a.label}
            </button>
          ))}
          {/* Tail pointing down at the tile. */}
          <div
            className="absolute w-2 h-2 rotate-45"
            style={{
              left: menu.tail,
              bottom: -5,
              background: "var(--theme-bg-widget)",
              borderRight: "1px solid var(--theme-border)",
              borderBottom: "1px solid var(--theme-border)",
            }}
          />
        </div>,
        document.body,
      )}
    </div>
  );
}
