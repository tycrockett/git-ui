import React, { useEffect, useRef, useState } from "react";
import type { HubTarget } from "../../stores/fleetStore";

export function useMentionPicker(targets: HubTarget[], initial = "") {
  const [text, setText] = useState(initial);
  const [caret, setCaret] = useState(initial.length);
  const [sel, setSel] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // The @word the caret sits in, which is what the picker completes.
  const fragment = /@([a-z0-9/-]*)$/i.exec(text.slice(0, caret))?.[1];
  // Substring, not prefix: `api` has to find @backend/api without typing the tab first.
  const matches =
    fragment === undefined || dismissed
      ? []
      : targets
          .filter((t) => {
            const f = fragment.toLowerCase();
            return t.handle.includes(f) || t.label.toLowerCase().includes(f);
          })
          .slice(0, 8);

  // Typing past a dismissal is a new mention, so Escape holds only for this fragment.
  useEffect(() => { setSel(0); setDismissed(false); }, [fragment]);

  const reset = (next: string) => {
    setText(next);
    setCaret(next.length);
  };

  const accept = (target: HubTarget) => {
    const before = text.slice(0, caret).replace(/@([a-z0-9/-]*)$/i, `@${target.handle} `);
    const next = before + text.slice(caret);
    setText(next);
    setCaret(before.length);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(before.length, before.length);
    });
  };

  const onPickerKey = (e: React.KeyboardEvent) => {
    if (matches.length === 0) return false;
    if (e.key === "ArrowDown") setSel((s) => (s + 1) % matches.length);
    else if (e.key === "ArrowUp") setSel((s) => (s - 1 + matches.length) % matches.length);
    else if (e.key === "Enter" || e.key === "Tab") accept(matches[sel]);
    else if (e.key === "Escape") setDismissed(true);
    else return false;
    e.preventDefault();
    return true;
  };

  const inputProps = {
    ref: inputRef,
    value: text,
    onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => { setText(e.target.value); setCaret(e.target.selectionStart); },
    onSelect: (e: React.SyntheticEvent<HTMLTextAreaElement>) => setCaret(e.currentTarget.selectionStart),
  };

  return { text, reset, matches, sel, setSel, accept, onPickerKey, inputProps, inputRef };
}

export const KIND_MARK: Record<HubTarget["kind"], string> = {
  group: "▣",
  workspace: "▪",
  terminal: "›",
};

export const MentionMenu: React.FC<{
  matches: HubTarget[];
  sel: number;
  setSel: (i: number) => void;
  accept: (t: HubTarget) => void;
}> = ({ matches, sel, setSel, accept }) =>
  matches.length === 0 ? null : (
    <div
      className="absolute left-4 right-4 bottom-full mb-1 rounded-md overflow-hidden z-10"
      style={{ background: "var(--theme-bg-surface)", border: "1px solid var(--theme-border)" }}
    >
      {matches.map((t, i) => (
        <div
          key={t.handle}
          onMouseDown={(ev) => { ev.preventDefault(); accept(t); }}
          onMouseEnter={() => setSel(i)}
          className="flex items-center gap-1.5 px-2 py-1 text-xs cursor-pointer"
          style={{ background: i === sel ? "var(--theme-bg-hover)" : undefined }}
        >
          <span className="flex-shrink-0 text-[9px] w-3" style={{ color: "var(--theme-fg-faint)" }}>
            {KIND_MARK[t.kind]}
          </span>
          <span style={{ color: "var(--theme-accent)" }}>@{t.handle}</span>
          <span className="truncate min-w-0" style={{ color: "var(--theme-fg-faint)" }}>
            {t.label} · {t.detail}
          </span>
        </div>
      ))}
    </div>
  );
