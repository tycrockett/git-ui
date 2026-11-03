import { useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Plus, X } from "@phosphor-icons/react";
import { terminalStatusAtom } from "../../stores/editorStore";
import { hubTargetsAtom } from "../../stores/fleetStore";
import { addMemberAtom, boardsAtom, ensureBoardAtom, postNoteAtom, removeMemberAtom } from "../../stores/boardStore";

const boxStyle = { background: "var(--theme-bg-input)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" };

function NewBoard({ termId, onDone }: { termId: string; onDone?: () => void }) {
  const ensureBoard = useSetAtom(ensureBoardAtom);
  const addMember = useSetAtom(addMemberAtom);
  const [name, setName] = useState("");
  const create = () => {
    if (!name.trim()) return;
    const board = ensureBoard(name);
    addMember({ boardId: board.id, sessionId: termId });
    setName("");
    onDone?.();
  };
  return (
    <div className="p-3 flex gap-2 text-xs">
      <input
        autoFocus
        placeholder="New board name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") create();
          if (e.key === "Escape") onDone?.();
        }}
        className="flex-1 min-w-0 rounded px-2 py-1 outline-none"
        style={boxStyle}
      />
      <button onClick={create} disabled={!name.trim()} className="px-2 rounded cursor-pointer disabled:opacity-40" style={boxStyle}>
        Create
      </button>
    </div>
  );
}

export function BoardPanel({ termId }: { termId: string }) {
  const boards = useAtomValue(boardsAtom).filter((b) => b.members.includes(termId));
  const targets = useAtomValue(hubTargetsAtom);
  const status = useAtomValue(terminalStatusAtom);
  const addMember = useSetAtom(addMemberAtom);
  const removeMember = useSetAtom(removeMemberAtom);
  const postNote = useSetAtom(postNoteAtom);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState("");

  const board = boards.find((b) => b.id === pickedId) ?? boards[boards.length - 1];
  if (!board) return <NewBoard termId={termId} />;
  if (creating) return <NewBoard termId={termId} onDone={() => setCreating(false)} />;
  const boardId = board.id;

  const sessions = targets.filter((t) => t.kind === "terminal" && t.members[0].sessionId && status[t.members[0].sessionId]?.claudePid);
  const labelOf = (sessionId: string) =>
    sessionId === termId
      ? "this terminal"
      : (targets.find((t) => t.kind === "terminal" && t.members[0].sessionId === sessionId)?.label ?? `closed terminal ${sessionId.slice(0, 8)}`);
  const candidates = sessions.filter((t) => !board.members.includes(t.members[0].sessionId!));

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    postNote({ boardId, from: "you", text });
    setDraft("");
  };

  return (
    <div className="h-full flex flex-col" style={{ background: "var(--theme-bg)", color: "var(--theme-fg)" }}>
      <div className="flex flex-wrap items-center gap-2 p-3 relative" style={{ borderBottom: "1px solid var(--theme-border)" }}>
        {boards.length > 1 ? (
          <select value={boardId} onChange={(e) => setPickedId(e.target.value)} className="text-sm font-bold rounded px-1 mr-2" style={boxStyle}>
            {boards.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-sm font-bold mr-2">{board.name}</span>
        )}
        {board.members.map((m) => (
          <span key={m} className="flex items-center gap-1 text-xs px-2 py-0.5 rounded" style={boxStyle}>
            {labelOf(m)}
            <button onClick={() => removeMember({ boardId, sessionId: m })} title="Remove from board">
              <X size={10} />
            </button>
          </span>
        ))}
        <button className="flex items-center gap-1 text-xs px-2 py-0.5 rounded" style={boxStyle} onClick={() => setPicking((p) => !p)}>
          <Plus size={10} /> invite
        </button>
        <button className="text-xs px-2 py-0.5 rounded ml-auto" style={boxStyle} onClick={() => setCreating(true)}>
          new board
        </button>
        {picking && (
          <div className="absolute left-3 top-full mt-1 z-10 min-w-64 rounded shadow-lg py-1" style={boxStyle}>
            {candidates.length === 0 && <div className="px-3 py-1 text-xs" style={{ color: "var(--theme-fg-muted)" }}>No other Claude sessions running</div>}
            {candidates.map((t) => (
              <button
                key={t.handle}
                className="block w-full text-left px-3 py-1 text-xs hover:opacity-70"
                onClick={() => {
                  addMember({ boardId, sessionId: t.members[0].sessionId! });
                  setPicking(false);
                }}
              >
                {t.label} <span style={{ color: "var(--theme-fg-muted)" }}>@{t.handle}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {board.notes.length === 0 && <div className="text-xs" style={{ color: "var(--theme-fg-muted)" }}>No notes yet.</div>}
        {board.notes.map((n) => (
          <div key={n.id}>
            <div className="text-xs" style={{ color: "var(--theme-fg-muted)" }}>
              {n.from} · {new Date(n.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
            </div>
            <div className="text-sm whitespace-pre-wrap">{n.text}</div>
          </div>
        ))}
      </div>
      <div className="p-3" style={{ borderTop: "1px solid var(--theme-border)" }}>
        <textarea
          className="w-full text-sm rounded p-2 resize-none"
          style={boxStyle}
          rows={2}
          placeholder="Post a note (⌘↵)"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.metaKey) {
              e.preventDefault();
              send();
            }
          }}
        />
      </div>
    </div>
  );
}
