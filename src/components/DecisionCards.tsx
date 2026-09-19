import React, { useEffect, useState } from "react";
import { useAtomValue } from "jotai";
import { ArrowSquareOutIcon, HandIcon } from "@phosphor-icons/react";
import { terminalStatusAtom, terminalsByWorkspaceAtom } from "../stores/editorStore";
import { queueWrite } from "../stores/agentsStore";

type Waiting = { sessionId: string; tabId: string; name: string; cwd: string; claudePid: number };

interface DecisionCardsProps {
  onOpenTerminal: (workspacePath: string, tabId: string) => void;
}

export const DecisionCards: React.FC<DecisionCardsProps> = ({ onOpenTerminal }) => {
  const status = useAtomValue(terminalStatusAtom);
  const byWorkspace = useAtomValue(terminalsByWorkspaceAtom);
  const [asked, setAsked] = useState<Record<string, PendingQuestion | null>>({});

  const waiting: Waiting[] = Object.entries(byWorkspace).flatMap(([cwd, terms]) =>
    (terms as any[])
      .filter((t) => status[t.sessionId]?.needsInput && status[t.sessionId]?.claudePid)
      .map((t) => ({
        sessionId: t.sessionId,
        tabId: t.id,
        name: t.name || cwd.split("/").pop() || cwd,
        cwd,
        claudePid: status[t.sessionId]!.claudePid as number,
      })),
  );

  // The dialog's own words come from the transcript, not the terminal's screen: a
  // redrawn TUI frame cannot be read back, but the AskUserQuestion behind it is json.
  const key = waiting.map((w) => `${w.sessionId}:${w.claudePid}`).join(",");
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void Promise.all(
      key.split(",").map(async (pair) => {
        const [sessionId, pid] = pair.split(":");
        return [sessionId, await window.claude.pendingQuestion(Number(pid))] as const;
      }),
    ).then((rows) => {
      if (!cancelled) setAsked(Object.fromEntries(rows));
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (!waiting.length) return null;

  return (
    <>
      {waiting.map((w) => {
        const q = asked[w.sessionId];
        return (
          <div
            key={w.sessionId}
            className="mb-3 rounded-lg p-3"
            style={{
              background: "var(--theme-bg-surface)",
              border: "1px solid var(--theme-warning, #d19a66)",
            }}
          >
            <div className="flex items-center gap-2">
              <HandIcon size={14} className="flex-shrink-0" style={{ color: "var(--theme-warning, #d19a66)" }} />
              <span className="truncate text-sm" style={{ color: "var(--theme-fg)" }}>
                {q?.header || `${w.name} is waiting on you`}
              </span>
              <button
                onClick={() => onOpenTerminal(w.cwd, w.tabId)}
                title={`Open ${w.name}`}
                className="ml-auto flex flex-shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                style={{ border: "1px solid var(--theme-border)", color: "var(--theme-fg-muted)" }}
              >
                <ArrowSquareOutIcon size={11} />
                Open
              </button>
            </div>

            {q?.header && (
              <p className="mt-0.5 text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
                {w.name}
              </p>
            )}

            {q ? (
              <>
                <p className="mt-2 text-xs" style={{ color: "var(--theme-fg-muted)" }}>
                  {q.question}
                </p>
                <div className="mt-2 flex flex-col gap-1">
                  {q.options.map((o, i) => (
                    <button
                      key={o.label}
                      onClick={() => void queueWrite(w.sessionId, `${i + 1}\r`)}
                      className="rounded px-2 py-1 text-left text-xs cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                      style={{ border: "1px solid var(--theme-border)" }}
                    >
                      <span style={{ color: "var(--theme-accent)" }}>{i + 1}.</span>{" "}
                      <span style={{ color: "var(--theme-fg)" }}>{o.label}</span>
                      {o.description && (
                        <span className="mt-0.5 block" style={{ color: "var(--theme-fg-faint)" }}>
                          {o.description}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                {q.multiSelect && (
                  <p className="mt-1 text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
                    Picks more than one — open it to answer properly.
                  </p>
                )}
              </>
            ) : (
              <p className="mt-2 text-xs" style={{ color: "var(--theme-fg-faint)" }}>
                It's blocked on something that isn't a question — open it to see.
              </p>
            )}
          </div>
        );
      })}
    </>
  );
};
