import { useEffect, useState } from "react";
import { atom, useAtom, useAtomValue } from "jotai";
import { CaretDown, CaretUp, ChatText, X } from "@phosphor-icons/react";
import { termInfoAtom } from "../../stores/editorStore";
import { revealText } from "../../services/terminalBuffer";

// sessionIds whose card the user folded down to its icon. Outside the component so the
// choice survives workspace switches (TerminalTab remounts).
const foldedPromptCardsAtom = atom<Record<string, true>>({});

// Translucent and blurred so the terminal shows through: it reads as hovering over the output.
const FLOATING = {
  backgroundColor: "color-mix(in srgb, var(--theme-bg-widget) 72%, transparent)",
  boxShadow: "0 4px 12px rgb(0 0 0 / 0.25), 0 1px 3px rgb(0 0 0 / 0.2)",
  color: "var(--theme-fg)",
};

/**
 * Floating card over an agent terminal showing the last prompt the user submitted.
 * The carets step back through the session's earlier prompts; clicking one scrolls the
 * terminal to where it was printed.
 */
export function TerminalPromptCard({ sessionId }: { sessionId: string }) {
  const info = useAtomValue(termInfoAtom(sessionId));
  const prompt = info?.prompt ?? null;
  const agent = info?.agent ?? null;
  const agentPid = info?.agentPid ?? null;
  const [folded, setFolded] = useAtom(foldedPromptCardsAtom);
  const [history, setHistory] = useState<string[]>([]);
  // How many prompts back from the latest; a new prompt snaps back to it.
  const [back, setBack] = useState(0);
  const [missing, setMissing] = useState(false);

  // Re-read whenever the latest prompt changes: that is exactly when the history grew.
  useEffect(() => {
    setBack(0);
    if (!prompt || !agent || !agentPid) return;
    let live = true;
    window.agents
      .prompts(agent, agentPid)
      // A resend of the same prompt is one step, not two identical ones.
      .then((p) => live && setHistory(p.filter((s, i) => s !== p[i - 1])))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [prompt, agent, agentPid]);

  useEffect(() => {
    if (!missing) return;
    const t = setTimeout(() => setMissing(false), 1500);
    return () => clearTimeout(t);
  }, [missing]);

  if (!prompt) return null;

  // The poll can see a prompt before the history read does; the card always ends on it.
  const list = history[history.length - 1] === prompt ? history : [...history, prompt];
  const at = Math.max(0, list.length - 1 - back);
  const shown = list[at];

  const setFold = (fold: boolean) =>
    setFolded((f) => {
      const next = { ...f };
      if (fold) next[sessionId] = true;
      else delete next[sessionId];
      return next;
    });

  const reveal = () => {
    // A drag that selected text in the card is a copy, not a jump.
    if (!window.getSelection()?.isCollapsed) return;
    if (!revealText(sessionId, shown)) setMissing(true);
  };

  const step = (by: number) => {
    setMissing(false);
    setBack((b) => Math.min(list.length - 1, Math.max(0, b + by)));
  };

  // inset-2 matches the xterm container, so a long prompt stops at the terminal's bottom and scrolls.
  return (
    <div className="pointer-events-none absolute inset-2 z-10 flex items-start justify-start">
      {folded[sessionId] ? (
        <button
          type="button"
          onClick={() => setFold(false)}
          className="pointer-events-auto rounded-lg p-1.5 backdrop-blur-md"
          style={{ ...FLOATING, color: "var(--theme-fg-muted)" }}
          title="Show last prompt"
        >
          <ChatText size={14} />
        </button>
      ) : (
        <div
          className="pointer-events-auto flex max-h-[min(75px,100%)] max-w-[400px] min-w-0 items-center gap-1.5 overflow-hidden rounded-lg px-2.5 py-1.5 text-[13px] leading-5 backdrop-blur-md"
          // Same face as the xterm it floats over (TerminalTab's fontFamily).
          style={{ ...FLOATING, fontFamily: "'JetBrains Mono', monospace" }}
        >
          <button
            type="button"
            onClick={() => setFold(true)}
            className="flex shrink-0"
            style={{ color: "var(--theme-fg-faint)" }}
            title="Hide last prompt"
          >
            <X size={12} />
          </button>
          {/* 3 lines × leading-5 + py-1.5 = 72px, inside the 75px cap; the ellipsis says there's more. */}
          <div
            onClick={reveal}
            className="line-clamp-3 min-w-0 cursor-pointer whitespace-pre-wrap break-words select-text"
            style={missing ? { color: "var(--theme-fg-faint)", fontStyle: "italic" } : undefined}
            title={`${shown}\n\nClick to scroll the terminal to this prompt`}
          >
            {missing ? "No longer in the terminal's scrollback" : shown}
          </div>
          {list.length > 1 && (
            <div
              // preventDefault keeps focus in the terminal, so stepping never interrupts typing.
              onMouseDown={(e) => e.preventDefault()}
              className="flex shrink-0 flex-col items-center text-[10px] leading-3"
              style={{ color: "var(--theme-fg-faint)" }}
            >
              <button type="button" onClick={() => step(1)} disabled={at === 0} className="disabled:opacity-30" title="Earlier prompt">
                <CaretUp size={12} />
              </button>
              <span className="tabular-nums">
                {at + 1}/{list.length}
              </span>
              <button type="button" onClick={() => step(-1)} disabled={back === 0} className="disabled:opacity-30" title="Later prompt">
                <CaretDown size={12} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
