import React, { useEffect, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { boltComposeTargetAtom, hubTargetsAtom, parsePost, submitPostAtom, type HubTarget } from "../../stores/fleetStore";
import { MentionMenu, useMentionPicker } from "../Editor/useMentionPicker";

// A tab with one terminal answers only to the workspace handle; with several, each has its own.
const handleFor = (targets: HubTarget[], sessionId: string | null) => {
  if (!sessionId) return null;
  const owns = (t: HubTarget) => t.members.length === 1 && t.members[0].sessionId === sessionId;
  return (targets.find((t) => t.kind === "terminal" && owns(t)) ?? targets.find((t) => t.kind === "workspace" && owns(t)))?.handle ?? null;
};

const Composer: React.FC<{ targets: HubTarget[]; initial: string; onClose: () => void }> = ({ targets, initial, onClose }) => {
  const submit = useSetAtom(submitPostAtom);
  const { text, matches, sel, setSel, accept, onPickerKey, inputProps, inputRef } = useMentionPicker(targets, initial);
  const plan = parsePost(text, targets.map((t) => t.handle));

  useEffect(() => {
    const el = inputRef.current;
    el?.focus();
    el?.setSelectionRange(initial.length, initial.length);
  }, [inputRef, initial]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh]" style={{ background: "rgba(0,0,0,0.35)" }} onMouseDown={onClose}>
      <div
        className="relative w-full max-w-[560px] px-4 py-3 rounded-md"
        style={{ background: "var(--theme-bg)", border: "1px solid var(--theme-border)" }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <MentionMenu matches={matches} sel={sel} setSel={setSel} accept={accept} />
        <textarea
          {...inputProps}
          onKeyDown={(e) => {
            if (onPickerKey(e)) return;
            if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              const body = text.trim();
              if (!body) return;
              void submit(body);
              onClose();
            }
          }}
          rows={3}
          placeholder="@handle …"
          className="w-full resize-none rounded-md px-3 py-2 text-xs outline-none"
          style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)" }}
        />
        <div className="pt-1 text-[10px]" style={{ color: "var(--theme-fg-faint)" }}>
          {plan.to ? `to @${plan.to}` : "address it with @handle"}
          {plan.refs.length > 0 && ` · briefed on ${plan.refs.map((r) => `@${r}`).join(", ")}`}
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
