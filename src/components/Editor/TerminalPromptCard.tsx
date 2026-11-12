import { atom, useAtom, useAtomValue } from "jotai";
import { ChatText, X } from "@phosphor-icons/react";
import { termInfoAtom } from "../../stores/editorStore";

// sessionIds whose card the user folded down to its icon. Outside the component so the
// choice survives workspace switches (TerminalTab remounts).
const foldedPromptCardsAtom = atom<Record<string, true>>({});

// Translucent and blurred so the terminal shows through: it reads as hovering over the output.
const FLOATING = {
  backgroundColor: "color-mix(in srgb, var(--theme-bg-widget) 72%, transparent)",
  boxShadow: "0 4px 12px rgb(0 0 0 / 0.25), 0 1px 3px rgb(0 0 0 / 0.2)",
  color: "var(--theme-fg)",
};

/** Floating card over an agent terminal showing the last prompt the user submitted. */
export function TerminalPromptCard({ sessionId }: { sessionId: string }) {
  const prompt = useAtomValue(termInfoAtom(sessionId))?.prompt ?? null;
  const [folded, setFolded] = useAtom(foldedPromptCardsAtom);

  if (!prompt) return null;

  const setFold = (fold: boolean) =>
    setFolded((f) => {
      const next = { ...f };
      if (fold) next[sessionId] = true;
      else delete next[sessionId];
      return next;
    });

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
          className="pointer-events-auto flex max-h-[min(75px,100%)] max-w-[400px] min-w-0 items-start gap-1.5 overflow-hidden rounded-lg px-2.5 py-1.5 text-[13px] leading-5 backdrop-blur-md"
          // Same face as the xterm it floats over (TerminalTab's fontFamily).
          style={{ ...FLOATING, fontFamily: "'JetBrains Mono', monospace" }}
        >
          <button
            type="button"
            onClick={() => setFold(true)}
            className="mt-1 shrink-0"
            style={{ color: "var(--theme-fg-faint)" }}
            title="Hide last prompt"
          >
            <X size={12} />
          </button>
          {/* 3 lines × leading-5 + py-1.5 = 72px, inside the 75px cap; the ellipsis says there's more. */}
          <div className="line-clamp-3 min-w-0 whitespace-pre-wrap break-words select-text" title={prompt}>
            {prompt}
          </div>
        </div>
      )}
    </div>
  );
}
