import React, { useEffect, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { ArrowUpIcon } from "@phosphor-icons/react";
import { boltComposeTargetAtom, hubTargetsAtom, parsePost, type HubTarget } from "../../stores/fleetStore";
import { forkOrRunAtom, submitBoltAtom } from "../../stores/boltCommandStore";
import { MentionMenu, useMentionPicker } from "../Editor/useMentionPicker";

// A tab with one terminal answers only to the workspace handle; with several, each has its own.
const handleFor = (targets: HubTarget[], sessionId: string | null) => {
  if (!sessionId) return null;
  const owns = (t: HubTarget) => t.members.length === 1 && t.members[0].sessionId === sessionId;
  return (targets.find((t) => t.kind === "terminal" && owns(t)) ?? targets.find((t) => t.kind === "workspace" && owns(t)))?.handle ?? null;
};

const Composer: React.FC<{ targets: HubTarget[]; initial: string; onClose: () => void }> = ({ targets, initial, onClose }) => {
  const submit = useSetAtom(submitBoltAtom);
  const fork = useSetAtom(forkOrRunAtom);
  const { text, matches, sel, setSel, accept, onPickerKey, inputProps, inputRef } = useMentionPicker(targets, initial);
  const plan = parsePost(text, targets.map((t) => t.handle));
  const addressed = targets.find((t) => t.handle === plan.to);
  const forkable = addressed?.members.length === 1 ? addressed.members[0].sessionId : null;

  useEffect(() => {
    const el = inputRef.current;
    el?.focus();
    el?.setSelectionRange(initial.length, initial.length);
  }, [inputRef, initial]);

  const send = () => {
    const body = text.trim();
    if (!body) return;
    if (forkable) void fork({ sessionId: forkable, text: body });
    else void submit(body);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh] px-4" style={{ background: "rgba(0,0,0,0.35)" }} onMouseDown={onClose}>
      <div
        className="w-full max-w-[400px] p-3 rounded-3xl shadow-2xl"
        style={{ background: "var(--theme-accent)", color: "#fff" }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="relative flex flex-col gap-2 rounded-2xl px-4 pt-3.5 pb-2.5" style={{ background: "rgba(0,0,0,0.35)" }}>
          <MentionMenu matches={matches} sel={sel} setSel={setSel} accept={accept} />
          <textarea
            {...inputProps}
            onKeyDown={(e) => {
              if (onPickerKey(e)) return;
              if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
            }}
            rows={3}
            placeholder="@handle …"
            className="w-full resize-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-white/50"
            style={{ color: "#fff" }}
          />
          <div className="flex items-center gap-2">
            <span className="flex-1 min-w-0 truncate text-[11px] text-white/70">
              {plan.to ? `to @${plan.to}${forkable ? " · runs as a fork" : ""}` : "address it with @handle"}
              {plan.refs.length > 0 && ` · briefed on ${plan.refs.map((r) => `@${r}`).join(", ")}`}
            </span>
            <button
              onClick={send}
              disabled={!text.trim()}
              className="flex-shrink-0 flex items-center justify-center w-8 h-8 rounded-full cursor-pointer disabled:opacity-40 disabled:cursor-default"
              style={{ background: "#fff", color: "var(--theme-accent)" }}
              aria-label="Send"
            >
              <ArrowUpIcon size={16} weight="bold" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const BoltCompose: React.FC = () => {
  const targets = useAtomValue(hubTargetsAtom);
  const target = useAtomValue(boltComposeTargetAtom);
  const setTarget = useSetAtom(boltComposeTargetAtom);
  const [open, setOpen] = useState<{ n: number; initial: string } | null>(null);

  // Capture runs before the terminal's own handler, so a right-click anywhere else clears it.
  useEffect(() => {
    const clear = () => setTarget(null);
    window.addEventListener("contextmenu", clear, true);
    return () => window.removeEventListener("contextmenu", clear, true);
  }, [setTarget]);

  useEffect(
    () =>
      window.lifecycle.onBoltCompose(() => {
        const handle = handleFor(targets, target);
        setOpen((o) => ({ n: (o?.n ?? 0) + 1, initial: handle ? `@${handle} ` : "" }));
      }),
    [targets, target],
  );

  if (!open) return null;
  return <Composer key={open.n} targets={targets} initial={open.initial} onClose={() => setOpen(null)} />;
};
