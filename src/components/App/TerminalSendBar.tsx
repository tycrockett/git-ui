import React, { useEffect, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { TerminalIcon, XIcon } from "@phosphor-icons/react";
import { terminalStatusAtom } from "../../stores/editorStore";
import {
  clearSelectionAtom,
  drainPendingAtom,
  pendingSendsAtom,
  readiness,
  sendTargetsAtom,
  sendToSelectedAtom,
} from "../../stores/terminalSendStore";
import { openFleetPageAtom } from "../../stores/fleetStore";

// Not the theme's blue: --theme-info is overridable per theme and several themes set it
// pale enough that white text on it fails to read.
const BLUE = "#2563eb";
const ON_BLUE_FAINT = "rgba(255, 255, 255, 0.65)";

// What a chip says about where its text is going. Picked to carry on the blue rather
// than from termBg, whose amber/accent range disappears against it.
const CHIP: Record<string, { bg: string; border?: string; title: string }> = {
  ready: { bg: "#22c55e", title: "ready — goes now" },
  queued: { bg: "rgba(255, 255, 255, 0.35)", title: "busy — takes it at its next prompt" },
  blocked: { bg: "#fbbf24", title: "waiting on you — answer it first" },
  start: { bg: "transparent", border: "1px dashed rgba(255, 255, 255, 0.7)", title: "no terminal — one will start" },
};

const StateChip: React.FC<{ kind: keyof typeof CHIP; label: string }> = ({ kind, label }) => (
  <span
    className="flex items-center justify-center flex-shrink-0 rounded-[3px]"
    title={`${label} — ${CHIP[kind].title}`}
    style={{
      width: 14,
      height: 14,
      background: CHIP[kind].bg,
      border: CHIP[kind].border,
      color: kind === "start" ? "rgba(255, 255, 255, 0.7)" : BLUE,
    }}
  >
    <TerminalIcon size={9} weight="bold" />
  </span>
);

// One box for however many terminals are selected. It is not a chat: what you type is
// typed into each of them, so a slash command is a slash command and prose is a prompt
// to the claude already running there.
export const TerminalSendBar: React.FC = () => {
  const { ids, spawn } = useAtomValue(sendTargetsAtom);
  const status = useAtomValue(terminalStatusAtom);
  const pending = useAtomValue(pendingSendsAtom);
  const send = useSetAtom(sendToSelectedAtom);
  const drain = useSetAtom(drainPendingAtom);
  const clear = useSetAtom(clearSelectionAtom);
  const openPage = useSetAtom(openFleetPageAtom);
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  // Readiness only changes when the status poll lands, so that is the drain's clock.
  useEffect(() => {
    drain();
  }, [status, drain]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  const queued = Object.values(pending).reduce((n, q) => n + q.length, 0);
  const count = ids.length + spawn.length;
  if (count === 0 && queued === 0) return null;

  const chips: { key: string; kind: keyof typeof CHIP; label: string }[] = [
    ...ids.map((id) => {
      const state = readiness(status[id]);
      const kind =
        state === "blocked" ? "blocked" : state === "ready" && !pending[id]?.length ? "ready" : "queued";
      return { key: id, kind: kind as keyof typeof CHIP, label: status[id]?.label?.trim() || "terminal" };
    }),
    ...spawn.map((p) => ({
      key: p,
      kind: "start" as keyof typeof CHIP,
      label: p.split("/").filter(Boolean).pop() || p,
    })),
  ];

  const submit = () => {
    const body = text.trim();
    if (!body || count === 0) return;
    setText("");
    // Await it: a workspace with nothing running spawns its terminal inside the send.
    void send(body).then((reached) => openPage({ prompt: body, sessionIds: reached }));
  };

  return (
    <div className="flex-shrink-0 px-2 pb-3 pt-2">
      <div
        className="rounded-lg p-3"
        style={{ background: BLUE, color: "#ffffff" }}
        data-hint-group="terminal-send"
      >
        <div className="flex items-center gap-2 pb-2">
          <span className="flex-shrink-0 text-[11px] font-semibold" style={{ color: "#ffffff" }}>
            {count > 0 ? `${count} selected` : `${queued} queued`}
          </span>
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            {chips.map((c) => (
              <StateChip key={c.key} kind={c.kind} label={c.label} />
            ))}
          </div>
          {count > 0 && (
            <button
              onClick={clear}
              title="Clear selection"
              className="ml-auto flex-shrink-0 rounded p-0.5 cursor-pointer hover:bg-[rgba(255,255,255,0.18)]"
              style={{ color: ON_BLUE_FAINT }}
            >
              <XIcon size={12} />
            </button>
          )}
        </div>
        <textarea
          ref={ref}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
            if (e.key === "Escape") clear();
          }}
          rows={1}
          placeholder={count > 0 ? "Send to selected…" : "Nothing selected"}
          disabled={count === 0}
          className="w-full resize-none rounded-lg px-3 py-2 text-xs outline-none placeholder:text-[rgba(255,255,255,0.5)]"
          style={{ background: "rgba(0, 0, 0, 0.28)", color: "#ffffff" }}
        />
      </div>
    </div>
  );
};
