import { useState } from "react";
import { atom, useAtom, useAtomValue } from "jotai";
import { CaretDown, CaretRight, X } from "@phosphor-icons/react";
import { termInfoAtom } from "../../stores/editorStore";

// sessionId → the prompt the user dismissed. Lives outside the component so a hidden
// card stays hidden across workspace switches (TerminalTab remounts), and keyed by the
// prompt itself so the next prompt the user submits brings the card back.
const dismissedPromptAtom = atom<Record<string, string>>({});

/** Floating card over an agent terminal showing the last prompt the user submitted. */
export function TerminalPromptCard({ sessionId }: { sessionId: string }) {
  const prompt = useAtomValue(termInfoAtom(sessionId))?.prompt ?? null;
  const [dismissed, setDismissed] = useAtom(dismissedPromptAtom);
  const [expanded, setExpanded] = useState(false);

  if (!prompt || dismissed[sessionId] === prompt) return null;

  return (
    <div className="pointer-events-none absolute inset-x-4 top-2 z-10 flex justify-start">
      <div
        className="pointer-events-auto flex max-w-[min(720px,100%)] min-w-0 items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-xs backdrop-blur-md"
        style={{
          // Translucent and blurred so the terminal shows through: it reads as hovering over the output.
          backgroundColor: "color-mix(in srgb, var(--theme-bg-widget) 72%, transparent)",
          boxShadow: "0 4px 12px rgb(0 0 0 / 0.25), 0 1px 3px rgb(0 0 0 / 0.2)",
          color: "var(--theme-fg)",
        }}
      >
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-0.5 shrink-0"
          style={{ color: "var(--theme-fg-muted)" }}
          title={expanded ? "Collapse" : "Expand"}
        >
          {expanded ? <CaretDown size={12} /> : <CaretRight size={12} />}
        </button>
        {expanded ? (
          <div className="max-h-[40vh] min-w-0 overflow-auto whitespace-pre-wrap break-words select-text">{prompt}</div>
        ) : (
          <div className="min-w-0 cursor-pointer truncate" onClick={() => setExpanded(true)}>
            {prompt}
          </div>
        )}
        <button
          type="button"
          onClick={() => setDismissed((d) => ({ ...d, [sessionId]: prompt }))}
          className="mt-0.5 shrink-0"
          style={{ color: "var(--theme-fg-faint)" }}
          title="Hide until the next prompt"
        >
          <X size={12} />
        </button>
      </div>
    </div>
  );
}
