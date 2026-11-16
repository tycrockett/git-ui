import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { selectAtom } from "jotai/utils";
import { columnsStateAtom, openFileAtom, openTerminalAtom, terminalStatusAtom, termInfoAtom } from "../../stores/editorStore";
import { hubTargetsAtom } from "../../stores/fleetStore";
import { deleteNoteAtom, notesAtom } from "../../stores/notesStore";
import { groupMemoriesAtom } from "../../stores/groupSessionStore";
import { normalizeTab, settingsAtom } from "../../stores/directoryStore";
import { groupHomeOf, groupKey } from "../../services/workspaces/workspaceActions";
import { getTerminal } from "../../services/terminalBuffer";
import { BrainIcon } from "@phosphor-icons/react";

const BUBBLE_WIDTH = 160;
// How long a new omp gets to come up before its note is dropped rather than pasted late, and how
// often it is checked on meanwhile.
const OMP_START_TIMEOUT_MS = 30_000;
const OMP_READY_CHECK_MS = 250;

// Bolt notes under an omp terminal: one tile per note, newest edit first. A click opens a bubble
// above the tile: inject and remove, inject, inject into new omp, open, remove. Inject pastes the
// note into this terminal's prompt without submitting it. Remove deletes the file with no undo;
// picking it from the bubble is the second, deliberate click.
// A note that @mentions this terminal (`@backend/k3f9`) or its workspace (`@backend`) is outlined
// and moved to the front, so the strip's clipping never hides it.
// A terminal in a group's home or one of its tabs also gets that group's memories, as square
// tiles after the mentions: the name on hover, a click opens the file.
export function NotesStrip({ termId, cwd }: { termId: string; cwd: string }) {
  const isOmp = useAtomValue(termInfoAtom(termId))?.agent === "omp";
  const notes = useAtomValue(notesAtom);
  const settings = useAtomValue(settingsAtom);
  const allMemories = useAtomValue(groupMemoriesAtom);
  // The deepest tab holding this cwd decides the group, so a home nested under a member still wins.
  const { group, memories } = useMemo(() => {
    const groups: string[] = settings.groups || [];
    const tabs = (settings.tabs || []).map(normalizeTab);
    const owner = tabs
      .filter((t) => cwd === t.path || cwd.startsWith(t.path + "/"))
      .sort((a, b) => b.path.length - a.path.length)[0];
    const name = owner && groupKey(owner, groups);
    const home = name ? groupHomeOf(tabs, name, groups) : undefined;
    return { group: name, memories: home ? allMemories[home.path] ?? [] : [] };
  }, [settings.groups, settings.tabs, cwd, allMemories]);
  const deleteNote = useSetAtom(deleteNoteAtom);
  const openFile = useSetAtom(openFileAtom);
  const openTerminal = useSetAtom(openTerminalAtom);
  // The store itself, not hooks: the new omp's tab takes this one's place, so the strip can
  // unmount while the paste is still waiting on omp.
  const store = useStore();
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
  if (!isOmp || (notes.length === 0 && memories.length === 0)) return null;

  // xterm's paste, not a raw pty write: it brackets the text when omp asked for bracketed
  // paste, so a multi-line note lands in the editor instead of submitting at its first newline.
  const inject = async (path: string) => {
    const term = getTerminal(termId);
    if (!term) return false;
    term.paste((await window.file.read(path)).replace(/\s+$/, ""));
    term.focus();
    return true;
  };

  // A fresh terminal in this one's directory, `omp` typed into it, and the note pasted once omp
  // is up. "Up" is the status poll naming omp as the foreground agent while xterm has bracketed
  // paste on: the shell turns it off to run a command, so it being on again means omp's editor
  // asked for it, and a multi-line note can't submit itself. Checked on a short timer, not by
  // subscribing to terminalStatusAtom: that atom only changes on a status change, and omp turns
  // paste mode on without causing one.
  const injectIntoNewOmp = async (path: string) => {
    const cwd = store.get(columnsStateAtom).groups.flatMap((g) => g.tabs).find((t) => t.terminalSessionId === termId)?.filePath;
    if (!cwd) return;
    const text = (await window.file.read(path)).replace(/\s+$/, "");
    const sessionId = await openTerminal(cwd);
    window.pty.write(sessionId, "omp\r");
    const started = Date.now();
    const check = setInterval(() => {
      if (Date.now() - started > OMP_START_TIMEOUT_MS) return clearInterval(check);
      const term = getTerminal(sessionId);
      if (store.get(terminalStatusAtom)[sessionId]?.agent !== "omp" || !term?.modes.bracketedPasteMode) return;
      clearInterval(check);
      term.paste(text);
      term.focus();
    }, OMP_READY_CHECK_MS);
  };

  const actions: { label: string; danger?: boolean; run: (path: string) => unknown }[] = [
    { label: "Inject and remove", run: async (p) => (await inject(p)) && deleteNote(p) },
    { label: "Inject", run: inject },
    { label: "Inject into new omp", run: injectIntoNewOmp },
    { label: "Open", run: (p) => openFile(p) },
    { label: "Remove", danger: true, run: (p) => deleteNote(p) },
  ];

  const noteTile = (n: (typeof notes)[number], hit: boolean) => {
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
  };

  return (
    // One row of h-6 tiles: tiles that don't fit wrap onto a second row the strip clips,
    // so only whole tiles show and nothing scrolls.
    <div className="shrink-0 h-6 flex flex-wrap content-start gap-x-1.5 overflow-hidden">
      {ordered.filter(({ hit }) => hit).map(({ n, hit }) => noteTile(n, hit))}
      {memories.map((m) => (
        <button
          key={m.path}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => openFile(m.path)}
          title={`${m.name}\n${group} memory`}
          className="shrink-0 w-6 h-6 rounded flex items-center justify-center cursor-pointer"
          style={{ background: "var(--theme-bg-surface)", color: "var(--theme-info)" }}
        >
          <BrainIcon size={13} weight="bold" />
        </button>
      ))}
      {ordered.filter(({ hit }) => !hit).map(({ n, hit }) => noteTile(n, hit))}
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
