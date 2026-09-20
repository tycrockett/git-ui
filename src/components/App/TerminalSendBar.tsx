import React, { useEffect, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { XIcon } from "@phosphor-icons/react";
import { terminalStatusAtom } from "../../stores/editorStore";
import {
  drainPendingAtom,
  pendingSendsAtom,
  readiness,
  selectedTerminalsAtom,
  sendToSelectedAtom,
} from "../../stores/terminalSendStore";

// One box for however many terminals are selected. It is not a chat: what you type is
// typed into each of them, so a slash command is a slash command and prose is a prompt
// to the claude already running there.
export const TerminalSendBar: React.FC = () => {
  const selected = useAtomValue(selectedTerminalsAtom);
  const status = useAtomValue(terminalStatusAtom);
  const pending = useAtomValue(pendingSendsAtom);
  const send = useSetAtom(sendToSelectedAtom);
  const drain = useSetAtom(drainPendingAtom);
  const setSelected = useSetAtom(selectedTerminalsAtom);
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
  if (selected.length === 0 && queued === 0) return null;

  const tally = selected.reduce(
    (acc, id) => {
      const state = readiness(status[id]);
      if (state === "ready" && !pending[id]?.length) acc.ready += 1;
      else if (state === "blocked") acc.blocked += 1;
      else acc.waiting += 1;
      return acc;
    },
    { ready: 0, waiting: 0, blocked: 0 },
  );

  const parts = [
    `${tally.ready} ready`,
    tally.waiting > 0 && `${tally.waiting} queued`,
    tally.blocked > 0 && `${tally.blocked} waiting on you`,
  ].filter(Boolean) as string[];

  const submit = () => {
    const body = text.trim();
    if (!body || selected.length === 0) return;
    send(body);
    setText("");
  };

  return (
    <div
      className="flex-shrink-0 px-2 pb-2 pt-1"
      style={{ borderTop: "1px solid var(--theme-border)" }}
      data-hint-group="terminal-send"
    >
      <div className="flex items-center gap-1 pb-1">
        <span className="truncate text-[10px]" style={{ color: "var(--theme-fg-faint)" }}>
          {selected.length > 0
            ? `${selected.length} selected — ${parts.join(" · ")}`
            : `${queued} queued`}
        </span>
        {selected.length > 0 && (
          <button
            onClick={() => setSelected([])}
            title="Clear selection"
            className="ml-auto flex-shrink-0 rounded p-0.5 cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg-faint)" }}
          >
            <XIcon size={11} />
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
          if (e.key === "Escape") setSelected([]);
        }}
        rows={1}
        placeholder={selected.length > 0 ? "Send to selected…" : "Nothing selected"}
        disabled={selected.length === 0}
        className="w-full resize-none rounded-md px-2 py-1.5 text-xs outline-none"
        style={{ background: "var(--theme-bg)", color: "var(--theme-fg)" }}
      />
    </div>
  );
};
