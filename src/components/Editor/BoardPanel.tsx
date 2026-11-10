import { useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Asterisk, Flag, Plus, Plugs, PlugsConnected, Trash, User, X } from "@phosphor-icons/react";
import { hubTargetsAtom } from "../../stores/fleetStore";
import { normalizeTab, settingsAtom } from "../../stores/directoryStore";
import { terminalsByWorkspaceAtom } from "../../stores/editorStore";
import { uniqueGraphName } from "../../stores/termGraphStore";
import { postToBoardAtom } from "../../stores/boardRelay";
import { addMemberAtom, boardsAtom, deleteBoardAtom, ensureBoardAtom, flaggedFor, removeMemberAtom } from "../../stores/boardStore";
import { STYLES, TOKENS } from "./TranscriptPanel";

const boxStyle = { background: "var(--theme-bg-input)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" };
const btnStyle = { background: "var(--theme-accent)", color: "#fff", borderRadius: 8 };
const muted = { color: "var(--theme-fg-muted)" };

const ADJ = ["Wobbly", "Sneaky", "Fuzzy", "Cosmic", "Grumpy", "Jolly", "Sleepy", "Bouncy", "Spicy", "Dizzy", "Mighty", "Sparkly", "Cranky", "Zesty", "Lucky"];
const MID = ["Neon", "Velvet", "Turbo", "Pickle", "Comet", "Taco", "Thunder", "Marmalade", "Pixel", "Bubble", "Waffle", "Disco", "Nebula", "Banjo", "Noodle"];
const NOUN = ["Otter", "Parade", "Wizard", "Llama", "Rocket", "Goblin", "Penguin", "Badger", "Kraken", "Yeti", "Walrus", "Moose", "Gecko", "Narwhal", "Ferret"];
const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)];

function funName(taken: Record<string, unknown>) {
  let name = "";
  for (let i = 0; i < 10; i++) {
    name = `${pick(ADJ)} ${pick(MID)} ${pick(NOUN)}`;
    if (!(name in taken)) return name;
  }
  return uniqueGraphName(name, taken);
}

export function BoardPanel({ termId }: { termId: string }) {
  const allBoards = useAtomValue(boardsAtom);
  const boards = allBoards.filter((b) => b.members.includes(termId));
  const targets = useAtomValue(hubTargetsAtom);
  const settings = useAtomValue(settingsAtom);
  const byWs = useAtomValue(terminalsByWorkspaceAtom);
  const ensureBoard = useSetAtom(ensureBoardAtom);
  const addMember = useSetAtom(addMemberAtom);
  const removeMember = useSetAtom(removeMemberAtom);
  const postNote = useSetAtom(postToBoardAtom);
  const deleteBoard = useSetAtom(deleteBoardAtom);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const create = () => {
    const board = ensureBoard(funName(Object.fromEntries(allBoards.map((b) => [b.name, true]))));
    addMember({ boardId: board.id, sessionId: termId });
    setPickedId(board.id);
  };

  const board = boards.find((b) => b.id === pickedId) ?? boards[boards.length - 1];

  const targetOf = (sessionId: string) => targets.find((t) => t.kind === "terminal" && t.members[0].sessionId === sessionId);
  const labelOf = (sessionId: string) => (sessionId === termId ? "this terminal" : (targetOf(sessionId)?.label ?? `closed terminal ${sessionId.slice(0, 8)}`));
  const handleOf = (sessionId: string) => {
    const handle = targetOf(sessionId)?.handle;
    return handle ? `@${handle}` : labelOf(sessionId);
  };

  const colorOf = (from: string) => {
    const sessionId = targets.find((t) => t.kind === "terminal" && `@${t.handle}` === from)?.members[0].sessionId;
    const path = sessionId && Object.entries(byWs).find(([, terms]) => terms.some((t) => t.sessionId === sessionId))?.[0];
    return path ? [...(settings.pinned || []), ...(settings.tabs || [])].map(normalizeTab).find((t) => t.path === path)?.color : undefined;
  };

  const send = () => {
    const text = draft.trim();
    if (!text || !board) return;
    postNote({ boardId: board.id, from: "you", text, push: true });
    setDraft("");
  };

  return (
    <div className="h-full flex" style={{ ...TOKENS, background: "var(--theme-bg)", color: "var(--theme-fg)" }}>
      <style>{STYLES}</style>
      <div className="w-44 shrink-0 flex flex-col overflow-y-auto p-2 gap-1" style={{ borderRight: "1px solid var(--theme-border)" }}>
        <button onClick={create} className="flex items-center gap-1 text-xs px-2 py-1 mb-1 cursor-pointer" style={btnStyle}>
          <Plus size={10} /> create board
        </button>
        {allBoards.map((b) => {
          const connected = b.members.includes(termId);
          const Icon = connected ? PlugsConnected : Plugs;
          return (
            <div
              key={b.id}
              role="button"
              onClick={() => {
                if (!connected) addMember({ boardId: b.id, sessionId: termId });
                setPickedId(b.id);
              }}
              className="group flex items-center gap-1.5 text-left text-xs px-2 py-1 rounded cursor-pointer"
              style={{ ...(b.id === board?.id ? boxStyle : { border: "1px solid transparent" }), ...(connected ? {} : muted) }}
              title={connected ? `${b.name} — connected` : `${b.name} — disconnected, click to connect`}
            >
              <Icon size={12} className="shrink-0" style={{ color: connected ? "var(--theme-accent)" : "var(--theme-fg-muted)" }} />
              <span className="truncate flex-1">{b.name}</span>
              {b.notes.some((n) => n.flags?.length) && <Flag size={11} weight="fill" className="shrink-0" style={{ color: "var(--theme-warning)" }} />}
              <button
                className="shrink-0 opacity-0 group-hover:opacity-100 hover:opacity-70 cursor-pointer"
                title="Delete board"
                onClick={(e) => {
                  e.stopPropagation();
                  if (window.confirm(`Delete ${b.name} and its notes?`)) deleteBoard(b.id);
                }}
              >
                <Trash size={12} />
              </button>
            </div>
          );
        })}
      </div>
      {!board ? (
        <div className="flex-1 p-3 text-xs" style={muted}>
          No board yet.
        </div>
      ) : (
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex flex-wrap items-center gap-2 p-3" style={{ borderBottom: "1px solid var(--theme-border)" }}>
            <span className="text-sm font-bold mr-2">{board.name}</span>
            {board.members.map((m) => (
              <span key={m} className="flex items-center gap-1 text-xs px-2 py-0.5 rounded" style={boxStyle}>
                {flaggedFor(board, m).length > 0 && (
                  <span title={`${flaggedFor(board, m).length} unread flagged`} className="flex items-center gap-0.5" style={{ color: "var(--theme-warning)" }}>
                    <Flag size={10} weight="fill" />
                    {flaggedFor(board, m).length}
                  </span>
                )}
                {labelOf(m)}
                <button onClick={() => removeMember({ boardId: board.id, sessionId: m })} title="Remove from board">
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2" style={{ background: "var(--tx-canvas)" }}>
            {board.notes.length === 0 && <div className="text-xs" style={muted}>No notes yet.</div>}
            {board.notes.map((n) => {
              const mine = n.from === "you";
              const tint = colorOf(n.from) ?? (mine ? "var(--theme-accent)" : "var(--tx-agent)");
              const NoteIcon = mine ? User : Asterisk;
              return (
                <div
                  key={n.id}
                  title={n.text}
                  className="transcript-card relative shrink-0 overflow-hidden flex flex-row gap-2 items-start p-3 leading-[1.35]"
                  style={{ borderRadius: 10, backgroundColor: "var(--tx-card)", border: "1px solid var(--tx-line)", boxShadow: "var(--tx-shadow)", color: "var(--tx-text)" }}
                >
                  <span className="shrink-0 w-10 h-10 flex items-center justify-center" style={{ borderRadius: 8, background: `color-mix(in srgb, ${tint} 14%, transparent)` }}>
                    <NoteIcon size={22} style={{ color: tint }} />
                  </span>
                  <span className="flex-1 min-w-0 flex flex-col gap-px">
                    <span className="flex items-baseline gap-2 min-w-0">
                      <span className="truncate flex-1 text-[9.35px] font-semibold">{n.from}</span>
                      <span className="shrink-0 text-[9.35px]" style={{ color: "var(--tx-text-3)" }}>
                        {new Date(n.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                      </span>
                    </span>
                    <span className="line-clamp-2 text-[9.35px]" style={{ color: "var(--tx-text-2)" }}>
                      {n.text.replace(/\s+/g, " ").trim()}
                    </span>
                    {n.flags?.length ? (
                      <span className="flex flex-wrap gap-1 mt-1">
                        {n.flags.map((f) => (
                          <span
                            key={f}
                            className="flex items-center gap-1 text-[9.35px] px-1.5 py-px rounded"
                            style={{ color: "var(--theme-warning)", background: "color-mix(in srgb, var(--theme-warning) 14%, transparent)" }}
                          >
                            <Flag size={9} weight="fill" /> unread · {handleOf(f)}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="p-3" style={{ borderTop: "1px solid var(--theme-border)" }}>
            <textarea
              className="w-full text-sm rounded p-2 resize-none"
              style={boxStyle}
              rows={2}
              placeholder="Post a note, @handle to push it to that session (⌘↵)"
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
      )}
    </div>
  );
}
