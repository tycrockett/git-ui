import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAtomValue } from "jotai";
import { boardCards, hubTargetsAtom, hubThreadAtom } from "../../stores/fleetStore";
import { CREATE_OBJECTS, CREATE_WORDS, parseScript } from "../../services/boltCommands/types";
import { helpGroups } from "../../services/commands/helpMetadata";

const PALETTE = helpGroups.flatMap((g) => g.entries);

const NODE_WORDS: Array<[string, string]> = [
  ["ask", '[live] [{t1}] "<question>" [as $var[:type]] — no target asks a fresh claude, :type parses the answer'],
  ["send", '"<text>" to {t1} [as $var] — types it into the terminal, as saves the output'],
  ["read", "{t1} [as $var] — latest claude message or shell output"],
  ["create", "{t1} terminal | claude | worktree …, tab \"path\", group \"name\""],
  ["for-each", "{list} as $item — indent the body"],
  ["if", "{var} empty | not-empty | = value"],
  ["else", "under an #if, same indent"],
  ["alert", '"<message>" [wait] — desktop notification, wait holds for Continue'],
  ["set", '$var "<value>"'],
  ["run", "[{t1}] <palette command> — e.g. sync, fetch, push; runs in t1, else the open workspace"],
];
const TYPES = ["string", "string[]", "number", "boolean"];
const KEYWORD = "#38bdf8";
// The input's pill and the posted bubble share these, so a line reads the same before and after sending.
export const PREFIX_COLORS: Record<string, string> = { "/": "var(--theme-success, #98c379)", "#": "#c678dd", ":": "#56b6c2" };

const TOKEN = /(#[\w-]+)|(\{[\w.-]+\})|(\$[\w.-]+(?::(?:string\[\]|string|number|boolean))?)|(@board:[a-z0-9/-]*|@[a-z0-9/-]+)/gi;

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

// `known` null paints every {var} as known: a posted script is read, not checked.
// `lead` paints the first `lead` characters as a Bolt command keyword.
export function paint(text: string, known: Set<string> | null, nodeColor: string, trailing = true, lead = 0, leadColor = KEYWORD, handleStyle?: React.CSSProperties): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = lead;
  if (lead)
    out.push(
      <span key="lead" style={pill(leadColor)}>
        {text.slice(0, lead)}
      </span>,
    );
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index!;
    if (at < lead) continue;
    if (at > last) out.push(text.slice(last, at));
    const [tok, node, use, decl] = m;
    const color = node
      ? nodeColor
      : use
        ? !known || known.has(tok.slice(1, -1))
          ? "#22c55e"
          : "#fb7185"
        : decl
          ? "#c084fc"
          : "#fbbf24";
    out.push(
      <span key={at} style={handleStyle && !node && !use && !decl ? handleStyle : pill(color)}>
        {tok}
      </span>,
    );
    last = at + tok.length;
  }
  out.push(text.slice(last) + (trailing ? "\n" : ""));
  return out;
}

type Props = {
  value: string;
  onChange: (v: string) => void;
  targets: string[];
  keywords?: Array<{ keyword: string; hint: string }>;
  commands?: Array<{ keyword: string; hint: string }>;
  scripts?: Array<{ keyword: string; hint: string }>;
  lead?: number;
  onEnter?: () => void;
  onTab?: () => boolean;
  showErrors?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  minHeight?: number;
  boxStyle?: React.CSSProperties;
  fg?: string;
  nodeColor?: string;
  menuUp?: boolean;
};

export const ScriptEditor: React.FC<Props> = ({
  value,
  onChange,
  targets,
  keywords = [],
  commands,
  scripts,
  lead = 0,
  onEnter,
  onTab,
  showErrors = true,
  autoFocus,
  placeholder = '#ask {t1} "write a handoff note for {t2}" as $note:string\n#send "{note}" to {t2}',
  minHeight = 120,
  boxStyle = { background: "var(--theme-bg-surface)", border: "1px solid var(--theme-border)" },
  fg = "var(--theme-fg)",
  nodeColor = "var(--theme-accent)",
  menuUp = false,
}) => {
  const handles = useAtomValue(hubTargetsAtom);
  const thread = useAtomValue(hubThreadAtom);
  const ref = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const [caret, setCaret] = useState(0);
  const [collapsed, setCollapsed] = useState(true);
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
    const lead = /^([\w-]+)$/.exec(before);
    if (lead && keywords.length)
      return {
        from: 0,
        items: keywords.filter((k) => k.keyword.startsWith(lead[1])).map((k) => ({ insert: `${k.keyword} `, label: k.keyword, hint: k.hint })),
      };
    const slash = commands && /^\/([\w.-]*)$/.exec(before);
    if (slash)
      return {
        from: 0,
        items: commands.filter((c) => c.keyword.startsWith(slash[1])).sort((a, b) => Number(b.keyword === slash[1]) - Number(a.keyword === slash[1])).map((c) => ({ insert: `/${c.keyword} `, label: `/${c.keyword}`, hint: c.hint })),
      };
    const colon = scripts && /^:([\w-]*)$/.exec(before);
    if (colon)
      return {
        from: 0,
        items: scripts.filter((c) => c.keyword.startsWith(colon[1])).sort((a, b) => Number(b.keyword === colon[1]) - Number(a.keyword === colon[1])).map((c) => ({ insert: `:${c.keyword} `, label: `:${c.keyword}`, hint: c.hint })),
      };
    const word = /(?:^|\n)[ \t]*#([\w-]*)$/.exec(before);
    if (word) {
      const f = word[1].toLowerCase();
      return {
        from: caret - word[1].length - 1,
        items: NODE_WORDS.filter(([w]) => w.toLowerCase().startsWith(f)).map(([w, hint]) => ({ insert: `#${w} `, label: `#${w}`, hint })),
      };
    }
    const object = /(?:^|\n)[ \t]*#create\s+(?:(\S+)\s+)?(\w*)$/.exec(before);
    if (object && !(object[1] && object[1] in CREATE_OBJECTS))
      return {
        from: caret - object[2].length,
        items: Object.entries(CREATE_OBJECTS)
          .filter(([o, spec]) => o.startsWith(object[2]) && (spec.target || !object[1]))
          .map(([o, spec]) => ({ insert: `${o} `, label: o, hint: spec.hint })),
      };
    const line = before.slice(before.lastIndexOf("\n") + 1);
    const verb = /^[ \t]*#run\s+(?:(?:\{[\w.-]+\}|@[\w/-]+)\s+)?([\w-]*)$/.exec(line);
    if (verb)
      return {
        from: caret - verb[1].length,
        items: PALETTE.filter((e) => e.name.startsWith(verb[1])).map((e) => ({ insert: `${e.name} `, label: e.name, hint: e.description })),
      };
    const flag = /^[ \t]*#run\s+(?:(?:\{[\w.-]+\}|@[\w/-]+)\s+)?(\S+)(?:\s+\S+)*?\s+(-[\w-]*)$/.exec(line);
    const entry = flag && PALETTE.find((e) => e.name === flag[1]);
    if (flag && entry) {
      const used = new Set(line.split(/\s+/));
      return {
        from: caret - flag[2].length,
        items: entry.flags.filter((f) => f.flag.startsWith(flag[2]) && !used.has(f.flag)).map((f) => ({ insert: `${f.flag} `, label: f.flag, hint: entry.name })),
      };
    }
    const create = /^[ \t]*#create\s+(.*)$/.exec(line);
    const key = /(?:^|\s)([\w-]*)$/.exec(line);
    const spec = create && Object.entries(CREATE_OBJECTS).find(([o]) => new RegExp(`(^|\\s)${o}(\\s|$)`).test(create[1]))?.[1];
    if (spec && key && (line.match(/"/g)?.length ?? 0) % 2 === 0) {
      const used = new Set(line.split(/\s+/));
      const items = [
        ...spec.keys.filter((k) => !used.has(k)).map((k) => ({ insert: `${k} `, label: k, hint: CREATE_WORDS[k] })),
        ...(/\sas\s+\$/.test(line) ? [] : [{ insert: "as $", label: "as $name", hint: "save what it made" }]),
      ].filter((i) => i.insert.startsWith(key[1]));
      if (items.length) return { from: caret - key[1].length, items };
    }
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
    const card = /(?:^|\s)@board:([a-z0-9/-]*)$/i.exec(before);
    if (card)
      return {
        from: caret - card[1].length - 7,
        items: boardCards(thread, handles)
          .filter((c) => c.ref.includes(card[1].toLowerCase()))
          .slice(0, 8)
          .map((c) => ({ insert: `@board:${c.ref} `, label: `@board:${c.ref}`, hint: c.card.text.split("\n")[0] })),
      };
    const at = /(?:^|\s)@([a-z0-9/-]*)$/i.exec(before);
    if (at)
      return {
        from: caret - at[1].length - 1,
        items: [
          ...(commands && before === `@${at[1]}` && "bolt".startsWith(at[1].toLowerCase()) ? [{ insert: "@bolt ", label: "@bolt", hint: "ask claude to drive Bolt" }] : []),
          ...handles.filter((h) => h.handle.includes(at[1].toLowerCase())).slice(0, 8).map((h) => ({ insert: `@${h.handle} `, label: `@${h.handle}`, hint: h.label })),
          ...("board".startsWith(at[1].toLowerCase()) ? [{ insert: "@board:", label: "@board:", hint: "a board card" }] : []),
        ],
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
      else if (e.key === "Enter" || e.key === "Tab") {
        const s = open.items[Math.min(sel, n - 1)];
        if (e.key === "Enter" && onEnter && !e.shiftKey && s.label === before) {
          e.preventDefault();
          onEnter();
          return;
        }
        accept(s);
      }
      else if (e.key === "Escape") setDismissedAt(open.from);
      else return;
      e.preventDefault();
      return;
    }
    if (onEnter && e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onEnter();
      return;
    }
    if (e.key === "Tab" && onTab?.()) {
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
    setCollapsed(el.selectionStart === el.selectionEnd);
    setSel(0);
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="relative rounded-md" style={boxStyle}>
        <div aria-hidden className="pointer-events-none" style={{ ...shared, minHeight, color: fg }}>
          {paint(value, known, nodeColor, true, lead || (/^\s*[/:][\w-]*/.exec(value)?.[0].length ?? 0), PREFIX_COLORS[value.trimStart()[0]] ?? KEYWORD)}
        </div>
        <div ref={mirror} aria-hidden className="absolute inset-0 invisible" style={shared}>
          {before}
          <span
            ref={mark}
            style={
              focused && collapsed
                ? { visibility: "visible", display: "inline-block", width: "1ch", height: "1.2em", verticalAlign: "text-top", lineHeight: "1.2em", background: "#fff", color: "#000" }
                : undefined
            }
          >
            {focused && collapsed && value[caret] !== "\n" ? value[caret] : null}
          </span>
        </div>
        <textarea
          ref={ref}
          value={value}
          spellCheck={false}
          autoFocus={autoFocus}
          placeholder={placeholder}
          onChange={(e) => {
            onChange(e.target.value);
            track(e.target);
          }}
          onSelect={(e) => track(e.currentTarget)}
          onKeyDown={onKey}
          onBlur={() => setFocused(false)}
          onFocus={() => setFocused(true)}
          className="absolute inset-0 w-full h-full resize-none outline-none bg-transparent"
          style={{ ...shared, color: "transparent", caretColor: "transparent" }}
        />
        {open && (
          <div
            className="absolute z-20 rounded-md overflow-hidden min-w-[220px] max-w-[420px]"
            style={{
              top: menuUp ? pos.top - 24 : pos.top,
              transform: menuUp ? "translateY(-100%)" : undefined,
              left: Math.max(0, pos.left),
              background: "var(--theme-bg-widget)",
              border: "1px solid var(--theme-border)",
            }}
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
      {showErrors && errors.map((e) => (
        <div key={`${e.line}:${e.message}`} className="text-[11px]" style={{ color: "#fb7185" }}>
          line {e.line}: {e.message}
        </div>
      ))}
    </div>
  );
};
