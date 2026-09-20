import React, { useEffect, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { XIcon } from "@phosphor-icons/react";
import { terminalStatusAtom } from "../../stores/editorStore";
import {
  clearSelectionAtom,
  drainPendingAtom,
  pendingSendsAtom,
  readiness,
  sendTargetsAtom,
  sendToSelectedAtom,
} from "../../stores/terminalSendStore";

// Not the theme's blue: --theme-info is overridable per theme and several themes set it
// pale enough that white text on it fails to read.
const BLUE = "#2563eb";
const ON_BLUE_FAINT = "rgba(255, 255, 255, 0.65)";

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

  const tally = ids.reduce(
    (acc, id) => {
      const state = readiness(status[id]);
      if (state === "blocked") acc.blocked += 1;
      else if (state === "ready" && !pending[id]?.length) acc.ready += 1;
      else acc.waiting += 1;
      return acc;
    },
    { ready: 0, waiting: 0, blocked: 0 },
  );

  const parts = [
    tally.ready > 0 && `${tally.ready} ready`,
    spawn.length > 0 && `${spawn.length} will start`,
    tally.waiting > 0 && `${tally.waiting} queued`,
    tally.blocked > 0 && `${tally.blocked} waiting on you`,
  ].filter(Boolean) as string[];

  const submit = () => {
    const body = text.trim();
    if (!body || count === 0) return;
    void send(body);
    setText("");
  };

  return (
    <div className="flex-shrink-0 px-2 pb-2 pt-2">
      <div
        className="rounded-md px-2 py-1.5"
        style={{ background: BLUE, color: "#ffffff" }}
        data-hint-group="terminal-send"
      >
        <div className="flex items-center gap-1 pb-1">
          <span className="truncate text-[10px]" style={{ color: ON_BLUE_FAINT }}>
            {count > 0 ? `${count} selected — ${parts.join(" · ")}` : `${queued} queued`}
          </span>
          {count > 0 && (
            <button
              onClick={clear}
              title="Clear selection"
              className="ml-auto flex-shrink-0 rounded p-0.5 cursor-pointer hover:bg-[rgba(255,255,255,0.18)]"
              style={{ color: ON_BLUE_FAINT }}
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
            if (e.key === "Escape") clear();
          }}
          rows={1}
          placeholder={count > 0 ? "Send to selected…" : "Nothing selected"}
          disabled={count === 0}
          className="w-full resize-none bg-transparent text-xs outline-none placeholder:text-[rgba(255,255,255,0.55)]"
          style={{ color: "#ffffff" }}
        />
      </div>
    </div>
  );
};
