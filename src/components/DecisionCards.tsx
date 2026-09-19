import React, { useEffect, useState } from "react";
import { useAtomValue } from "jotai";
import { HandIcon } from "@phosphor-icons/react";
import { terminalStatusAtom, terminalsByWorkspaceAtom } from "../stores/editorStore";
import { queueWrite } from "../stores/agentsStore";

type Waiting = { sessionId: string; name: string; cwd: string; label: string };

type Choice = { n: string; text: string };

// The dialog is on the terminal's screen, so its own tail is the question. Lines like
// "  2. Keep, don't commit" are the options claude is offering.
const OPTION = /^\s*(\d+)\.\s+(\S.*)$/;

function choicesFrom(tail: string): { question: string; choices: Choice[] } {
  const lines = tail.split("\n");
  const choices: Choice[] = [];
  let firstAt = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const hit = OPTION.exec(lines[i]);
    if (!hit) continue;
    // Restart on a fresh run of numbers so only the last dialog counts.
    if (hit[1] === "1") {
      choices.length = 0;
      firstAt = i;
    }
    if (choices.length || hit[1] === "1") choices.push({ n: hit[1], text: hit[2].trim() });
  }
  const question = lines
    .slice(Math.max(0, firstAt - 6), firstAt)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ")
    .slice(-300);
  return { question, choices };
}

export const DecisionCards: React.FC = () => {
  const status = useAtomValue(terminalStatusAtom);
  const byWorkspace = useAtomValue(terminalsByWorkspaceAtom);
  const [tails, setTails] = useState<Record<string, string>>({});

  const waiting: Waiting[] = Object.entries(byWorkspace).flatMap(([cwd, terms]) =>
    (terms as any[])
      .filter((t) => status[t.sessionId]?.needsInput)
      .map((t) => ({
        sessionId: t.sessionId,
        name: t.name || cwd.split("/").pop() || cwd,
        cwd,
        label: status[t.sessionId]?.label || "",
      })),
  );

  const key = waiting.map((w) => w.sessionId).join(",");
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void Promise.all(
      key.split(",").map(async (sessionId) => [sessionId, (await window.pty.tail(sessionId, 40)) || ""] as const),
    ).then((rows) => {
      if (!cancelled) setTails(Object.fromEntries(rows));
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (!waiting.length) return null;

  return (
    <>
      {waiting.map((w) => {
        const { question, choices } = choicesFrom(tails[w.sessionId] || "");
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
              <HandIcon size={14} style={{ color: "var(--theme-warning, #d19a66)" }} />
              <span className="text-sm" style={{ color: "var(--theme-fg)" }}>
                {w.name} is waiting on you
              </span>
              <span className="ml-auto truncate text-[11px] font-mono" style={{ color: "var(--theme-fg-faint)" }}>
                {w.cwd}
              </span>
            </div>

            {question && (
              <p className="mt-2 text-xs" style={{ color: "var(--theme-fg-muted)" }}>
                {question}
              </p>
            )}

            {choices.length > 0 ? (
              <div className="mt-2 flex flex-col gap-1">
                {choices.map((c) => (
                  <button
                    key={c.n}
                    onClick={() => void queueWrite(w.sessionId, `${c.n}\r`)}
                    className="rounded px-2 py-1 text-left text-xs cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                    style={{ border: "1px solid var(--theme-border)", color: "var(--theme-fg)" }}
                  >
                    <span style={{ color: "var(--theme-accent)" }}>{c.n}.</span> {c.text}
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs" style={{ color: "var(--theme-fg-faint)" }}>
                Open the terminal to answer — the prompt isn't a numbered list.
              </p>
            )}
          </div>
        );
      })}
    </>
  );
};
