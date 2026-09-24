import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAtomValue } from "jotai";
import { hubTargetsAtom } from "../../stores/fleetStore";
import { parseScript } from "../../services/boltCommands/types";

const NODE_WORDS: Array<[string, string]> = [
  ["fetch", "[live] {t1} <question> as $var:type"],
  ["send", "[headless] <text> to {t1}"],
  ["create", "{t1} terminal \"cmd\" | claude \"prompt\" | worktree …"],
  ["for-each", "{list} as $item — indent the body"],
  ["if", "{var} empty | not-empty | = value"],
  ["else", "under an #if, same indent"],
  ["approve", "<message> — waits for Continue"],
  ["sync", "{t1}"],
  ["git-fetch", "{t1}"],
  ["push", "{t1}"],
  ["run", "<palette command>"],
];
const TYPES = ["string", "string[]", "number", "boolean"];
const CREATE_OBJECTS: Array<[string, string]> = [
  ["terminal", "{t1} \"npm run dev\" [as $term] — a shell, runs the command"],
  ["claude", "{t1} \"prompt\" [as $term] — opens claude and waits for it"],
  ["worktree", "{t1} branches={list} parent=main [as $wts]"],
];

const TOKEN = /(#[\w-]+)|(\{[\w.-]+\})|(\$[\w.-]+(?::(?:string\[\]|string|number|boolean))?)|(@[a-z0-9/-]+)/gi;

type Suggestion = { insert: string; label: string; hint: string };

const shared: React.CSSProperties = {
  fontFamily: "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)",
  fontSize: 12,
  lineHeight: "20px",
  padding: "8px 10px",
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
};

// Pills carry no padding or border: anything that changes a glyph's width would drift the backdrop from the caret.
const pill = (color: string): React.CSSProperties => ({
  color,
  background: `color-mix(in srgb, ${color} 18%, transparent)`,
  borderRadius: 3,
  boxShadow: `0 0 0 1px color-mix(in srgb, ${color} 18%, transparent)`,
});

function paint(text: string, known: Set<string>): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index!;
    if (at > last) out.push(text.slice(last, at));
    const [tok, node, use, decl] = m;
    const color = node
      ? "var(--theme-accent)"
      : use
        ? known.has(tok.slice(1, -1))
          ? "#22c55e"
          : "#fb7185"
        : decl
          ? "#c084fc"
          : "#fbbf24";
    out.push(
      <span key={at} style={pill(color)}>
        {tok}
      </span>,
    );
    last = at + tok.length;
  }
  out.push(text.slice(last) + "\n");
  return out;
}

export const ScriptEditor: React.FC<{ value: string; onChange: (v: string) => void; targets: string[] }> = ({ value, onChange, targets }) => {
  const handles = useAtomValue(hubTargetsAtom);
  const ref = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const [caret, setCaret] = useState(0);
  const [sel, setSel] = useState(0);
  const [dismissedAt, setDismissedAt] = useState(-1);
  const [focused, setFocused] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });

  const { errors } = useMemo(() => parseScript(value), [value]);
  const known = useMemo(() => {
    const vars = new Set([...targets, "input"]);
    for (const m of value.matchAll(/\$([\w.-]+)/g)) vars.add(m[1]);
    return vars;
  }, [value, targets]);

  const before = value.slice(0, caret);
  const suggestions: { from: number; items: Suggestion[] } | null = (() => {
    const word = /(?:^|\n)[ \t]*#([\w-]*)$/.exec(before);
    if (word) {
      const f = word[1].toLowerCase();
      return {
        from: caret - word[1].length - 1,
        items: NODE_WORDS.filter(([w]) => w.toLowerCase().startsWith(f)).map(([w, hint]) => ({ insert: `#${w} `, label: `#${w}`, hint })),
      };
    }
    const object = /(?:^|\n)[ \t]*#create\s+(?:(\S+)\s+)?(\w*)$/.exec(before);
    if (object && !CREATE_OBJECTS.some(([o]) => o === object[1]))
      return {
        from: caret - object[2].length,
        items: CREATE_OBJECTS.filter(([o]) => o.startsWith(object[2])).map(([o, hint]) => ({ insert: `${o} `, label: o, hint })),
      };
    const use = /\{([\w.-]*)$/.exec(before);
    if (use)
      return {
        from: caret - use[1].length - 1,
        items: [...known].filter((v) => v.startsWith(use[1])).map((v) => ({ insert: `{${v}}`, label: `{${v}}`, hint: targets.includes(v) ? "target" : v === "input" ? "text after the targets" : "var" })),
      };
    const type = /\$[\w.-]+:([\w[\]]*)$/.exec(before);
    if (type)
      return {
        from: caret - type[1].length,
        items: TYPES.filter((t) => t.startsWith(type[1])).map((t) => ({ insert: `${t} `, label: t, hint: "type" })),
      };
    const at = /(?:^|\s)@([a-z0-9/-]*)$/i.exec(before);
    if (at)
      return {
        from: caret - at[1].length - 1,
        items: handles.filter((h) => h.handle.includes(at[1].toLowerCase())).slice(0, 8).map((h) => ({ insert: `@${h.handle} `, label: `@${h.handle}`, hint: h.label })),
      };
    return null;
  })();
  const open = focused && suggestions && suggestions.items.length > 0 && dismissedAt !== suggestions.from ? suggestions : null;

  useLayoutEffect(() => {
    const m = mark.current;
    if (m) setPos({ top: m.offsetTop + 20, left: m.offsetLeft });
  }, [before]);

  const accept = (s: Suggestion) => {
    if (!open) return;
    const next = value.slice(0, open.from) + s.insert + value.slice(caret);
    const at = open.from + s.insert.length;
    onChange(next);
    setCaret(at);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(at, at);
    });
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (open) {
      const n = open.items.length;
      if (e.key === "ArrowDown") setSel((s) => (s + 1) % n);
      else if (e.key === "ArrowUp") setSel((s) => (s - 1 + n) % n);
      else if (e.key === "Enter" || e.key === "Tab") accept(open.items[Math.min(sel, n - 1)]);
      else if (e.key === "Escape") setDismissedAt(open.from);
      else return;
      e.preventDefault();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const el = e.currentTarget;
      const at = el.selectionStart;
      onChange(value.slice(0, at) + "  " + value.slice(el.selectionEnd));
      requestAnimationFrame(() => el.setSelectionRange(at + 2, at + 2));
    }
  };

  const track = (el: HTMLTextAreaElement) => {
    setCaret(el.selectionStart);
    setSel(0);
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="relative rounded-md" style={{ background: "var(--theme-bg-surface)", border: "1px solid var(--theme-border)" }}>
        <div aria-hidden className="pointer-events-none" style={{ ...shared, minHeight: 120, color: "var(--theme-fg)" }}>
          {paint(value, known)}
        </div>
        <div ref={mirror} aria-hidden className="absolute inset-0 invisible" style={shared}>
          {before}
          <span ref={mark} />
        </div>
        <textarea
          ref={ref}
          value={value}
          spellCheck={false}
          placeholder={"#fetch {t1} write a handoff note for {t2} as $note:string\n#send {note} to {t2}"}
          onChange={(e) => {
            onChange(e.target.value);
            track(e.target);
          }}
          onSelect={(e) => track(e.currentTarget)}
          onKeyDown={onKey}
          onBlur={() => setFocused(false)}
          onFocus={() => setFocused(true)}
          className="absolute inset-0 w-full h-full resize-none outline-none bg-transparent"
          style={{ ...shared, color: "transparent", caretColor: "var(--theme-fg)" }}
        />
        {open && (
          <div
            className="absolute z-20 rounded-md overflow-hidden min-w-[220px] max-w-[420px]"
            style={{ top: pos.top, left: Math.max(0, pos.left), background: "var(--theme-bg-widget)", border: "1px solid var(--theme-border)" }}
          >
            {open.items.map((s, i) => (
              <div
                key={s.label}
                onMouseDown={(ev) => {
                  ev.preventDefault();
                  accept(s);
                }}
                onMouseEnter={() => setSel(i)}
                className="flex items-center gap-2 px-2 py-1 text-xs cursor-pointer"
                style={{ background: i === sel ? "var(--theme-bg-hover)" : undefined }}
              >
                <span style={{ color: "var(--theme-accent)" }}>{s.label}</span>
                <span className="truncate min-w-0" style={{ color: "var(--theme-fg-faint)" }}>
                  {s.hint}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      {errors.map((e) => (
        <div key={`${e.line}:${e.message}`} className="text-[11px]" style={{ color: "#fb7185" }}>
          line {e.line}: {e.message}
        </div>
      ))}
    </div>
  );
};
