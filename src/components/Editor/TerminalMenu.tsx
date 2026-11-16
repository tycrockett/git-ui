import { useEffect, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { DotsThree } from "@phosphor-icons/react";
import { openTerminalAtom, termInfoAtom } from "../../stores/editorStore";
import { shellQuote } from "../../services/ontology/prompt";

// The floating ⋯ in the top-right of a terminal running omp. Duplicate opens a fresh terminal in
// this one's directory on `omp --fork <session jsonl>`: omp copies the transcript into a new
// session (repairing a turn cut off mid-write), so the copy carries the whole conversation while
// the original keeps running. agentResume is that jsonl path, read off the tty's omp pointer by
// the status poll; until the first poll names it there is nothing to fork, so the item waits.
export function TerminalMenu({ termId, cwd }: { termId: string; cwd: string }) {
  const info = useAtomValue(termInfoAtom(termId));
  const openTerminal = useSetAtom(openTerminalAtom);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (info?.agent !== "omp") return null;
  const session = info.agentResume;

  const items: { label: string; hint: string; run: (() => unknown) | null }[] = [
    {
      label: "Duplicate",
      hint: session ? "Fork this session into a new terminal" : "Waiting for omp to name its session",
      run: session ? async () => window.pty.write(await openTerminal(cwd), `omp --fork ${shellQuote(session)}\r`) : null,
    },
  ];

  return (
    <div className="absolute top-2 right-2 z-10 text-xs">
      <button
        onClick={() => setOpen(!open)}
        className="p-1 rounded cursor-pointer opacity-60 hover:opacity-100 transition-opacity"
        style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)", opacity: open ? 1 : undefined }}
        title="Session actions"
      >
        <DotsThree size={14} weight="bold" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0" onMouseDown={() => setOpen(false)} />
          <div
            className="absolute right-0 mt-1 min-w-44 py-1 rounded-md shadow-lg dropdown-animate-in"
            style={{ background: "var(--theme-bg-surface)", border: "1px solid var(--theme-border)" }}
          >
            {items.map((item) => (
              <button
                key={item.label}
                disabled={!item.run}
                title={item.hint}
                onClick={() => {
                  setOpen(false);
                  void item.run?.();
                }}
                className="w-full text-left px-3 py-1.5 cursor-pointer truncate transition-colors hover:bg-[var(--theme-bg-hover)] disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent"
                style={{ color: "var(--theme-fg)" }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
