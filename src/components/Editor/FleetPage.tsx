import React, { useEffect, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { fleetPagesAtom, sendToPageAtom } from "../../stores/fleetStore";
import { terminalsByWorkspaceAtom, type WorkspaceTerminal } from "../../stores/editorStore";
import { TerminalChip } from "../App/TerminalChip";
import { TerminalTab } from "./TerminalTab";

interface FleetPageProps {
  pageId: string;
  visible: boolean;
  groupActive: boolean;
}

export const FleetPage: React.FC<FleetPageProps> = ({ pageId, visible, groupActive }) => {
  const page = useAtomValue(fleetPagesAtom)[pageId];
  const byWs = useAtomValue(terminalsByWorkspaceAtom);
  const send = useSetAtom(sendToPageAtom);
  const [text, setText] = useState("");
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [page?.messages.length]);

  // No record means the tab was closed and this render is on its way out.
  if (!page) return null;

  const all: WorkspaceTerminal[] = Object.values(byWs).flat();
  const terms = page.sessionIds
    .map((id) => all.find((t) => t.sessionId === id))
    .filter((t): t is WorkspaceTerminal => !!t);

  const submit = () => {
    const body = text.trim();
    if (!body) return;
    send({ pageId, text: body });
    setText("");
  };

  return (
    <div
      className="absolute inset-0 flex"
      style={{ display: visible ? "flex" : "none", background: "var(--theme-bg)" }}
    >
      <div
        className="flex flex-col flex-shrink-0 h-full"
        style={{ width: 300, maxWidth: 300, borderRight: "1px solid var(--theme-border)" }}
      >
        <div ref={logRef} className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-2">
          {page.messages.map((m, i) => (
            <div
              key={i}
              className="rounded-md px-2.5 py-2 text-xs whitespace-pre-wrap break-words"
              style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)" }}
            >
              {m}
            </div>
          ))}
        </div>

        <div className="flex-shrink-0 px-3 py-2 flex flex-col gap-1.5" style={{ borderTop: "1px solid var(--theme-border)" }}>
          <span className="text-[10px] uppercase tracking-wide" style={{ color: "var(--theme-fg-faint)" }}>
            {terms.length} of {page.sessionIds.length}
          </span>
          {terms.map((t, i) => (
            <TerminalChip key={t.sessionId} term={t} index={i} />
          ))}
        </div>

        <div className="flex-shrink-0 p-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={2}
            placeholder="Send to these terminals…"
            className="w-full resize-none rounded-md px-2.5 py-2 text-xs outline-none"
            style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)" }}
          />
        </div>
      </div>

      {/* One xterm per session, re-parented on mount, so only the active group may draw them. */}
      <div className="flex-1 flex min-w-0">
        {groupActive ? (
          terms.map((t) => (
            <div
              key={t.sessionId}
              className="relative flex-1 min-w-0 h-full"
              style={{ borderLeft: "1px solid var(--theme-border)" }}
            >
              <TerminalTab sessionId={t.sessionId} visible={visible} groupActive={groupActive} cwd={t.cwd} />
            </div>
          ))
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs" style={{ color: "var(--theme-fg-faint)" }}>
            Focus this page to show its terminals
          </div>
        )}
      </div>
    </div>
  );
};
