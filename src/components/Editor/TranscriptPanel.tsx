import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  PULSE_MS,
  applyTailEventsAtom,
  busy,
  columns,
  resetTranscriptAtom,
  transcriptAtom,
  type CardNode,
  type Column,
  type Pulse,
} from "../../stores/transcriptStore";
import { openFileAtom, terminalStatusAtom } from "../../stores/editorStore";
import {
  Eye,
  FilePlus,
  Globe,
  ListChecks,
  MagnifyingGlass,
  Notebook,
  PencilSimple,
  Plug,
  Question,
  Robot,
  Sparkle,
  Terminal,
  Wrench,
  type Icon,
} from "@phosphor-icons/react";

const COLUMNS = [
  ["agent", "agents"],
  ["tool", "tools + mcp"],
  ["file", "files"],
] as const;

const TOOL_ICONS: Record<string, Icon> = {
  Read: Eye,
  Write: FilePlus,
  Edit: PencilSimple,
  MultiEdit: PencilSimple,
  NotebookEdit: Notebook,
  Bash: Terminal,
  Grep: MagnifyingGlass,
  Glob: MagnifyingGlass,
  ToolSearch: MagnifyingGlass,
  WebSearch: Globe,
  WebFetch: Globe,
  AskUserQuestion: Question,
  EnterPlanMode: ListChecks,
  ExitPlanMode: ListChecks,
  Skill: Sparkle,
};

function cardIcon(card: CardNode): Icon | undefined {
  if (card.column === "root") return undefined;
  if (card.id.startsWith("mcp:")) return Plug;
  if (card.column === "agent") return Robot;
  return TOOL_ICONS[card.kind ?? ""] ?? Wrench;
}

type Point = { x: number; y: number };
type Line = { id: string; d: string; full: boolean };

// A dot running forward lights its card on arrival; one running back lights it as it leaves.
function hitAnimation(pulse: Pulse, el: HTMLElement): [Keyframe[], KeyframeAnimationOptions] {
  const [frames, opts] = hitFrames(pulse, el);
  return [frames, { ...opts, delay: pulse.delay + (pulse.reverse ? 0 : PULSE_MS * 0.8) }];
}

function hitFrames(pulse: Pulse, el: HTMLElement): [Keyframe[], KeyframeAnimationOptions] {
  const css = getComputedStyle(el);
  const color = pulse.kind === "write" ? css.getPropertyValue("--theme-accent") : pulse.kind === "read" ? css.getPropertyValue("--theme-fg-muted") : pulse.color;
  const base = { transform: "none", boxShadow: "0 0 0 0 transparent" };
  const lit = { boxShadow: `0 0 0 2px ${color}`, background: `color-mix(in srgb, ${color} 22%, var(--theme-bg-surface))` };
  if (pulse.kind === "write")
    return [
      [base, { ...lit, transform: "scale(1.04)" }, { ...lit, transform: "scale(0.99)" }, base],
      { duration: 650, easing: "ease-out" },
    ];
  if (pulse.kind === "read")
    return [
      [base, { ...lit, transform: "translateX(3px)" }, base],
      { duration: 500, easing: "ease-out" },
    ];
  return [[base, lit, base], { duration: 500, easing: "ease-out" }];
}

// The card has room for two lines, so show the end of what was said, not the start.
const lastLines = (text: string) => text.split("\n").filter((l) => l.trim()).slice(-2).join(" ").slice(-160);

function Card({
  card,
  done,
  active,
  hit,
  onRef,
  onOpen,
}: {
  card: CardNode;
  done: boolean;
  active: boolean;
  hit?: Pulse;
  onRef: (el: HTMLElement | null) => void;
  onOpen: () => void;
}) {
  const el = useRef<HTMLDivElement | null>(null);
  // Tool and file cards say what they are with the icon; agents keep their type in words.
  const label = card.column === "agent" && card.kind ? `${card.kind}: ${card.title}` : card.title;
  const CardIcon = cardIcon(card);
  useEffect(() => {
    if (hit && el.current) el.current.animate(...hitAnimation(hit, el.current));
  }, [hit]);
  return (
    <div
      ref={(node) => {
        el.current = node;
        onRef(node);
      }}
      onClick={card.file ? onOpen : undefined}
      title={[card.kind, card.file ?? label].filter(Boolean).join(" ")}
      className="shrink-0 rounded px-2 py-1.5 font-mono text-xs flex flex-col"
      style={{
        background: "var(--theme-bg-surface)",
        color: "var(--theme-fg)",
        border: `1px solid ${card.column === "root" ? "var(--theme-accent)" : "var(--theme-border, var(--theme-fg-muted))"}`,
        opacity: done ? 0.45 : 1,
        cursor: card.file ? "pointer" : "default",
        animation: active ? "transcript-busy 1.4s ease-in-out infinite" : undefined,
      }}
    >
      <span className="truncate flex items-center gap-1.5">
        {CardIcon && <CardIcon size={13} className="shrink-0" style={{ color: "var(--theme-fg-muted)" }} />}
        <span className="truncate">{label}</span>
      </span>
      {card.detail && (
        <span className="truncate text-[10px]" style={{ color: "var(--theme-fg-muted)" }}>
          {card.detail}
        </span>
      )}
      {card.said && (
        <span title={card.said} className="line-clamp-2 font-sans text-[10px] leading-snug mt-0.5" style={{ color: "var(--theme-fg-muted)" }}>
          {lastLines(card.said)}
        </span>
      )}
    </div>
  );
}

// SMIL begin times are relative to the SVG's load, so each dot starts itself on mount.
function PulseDot({ path, pulse }: { path: string; pulse: Pulse }) {
  const motion = useRef<SVGAnimateMotionElement>(null);
  const fade = useRef<SVGAnimateElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      motion.current?.beginElement();
      fade.current?.beginElement();
    }, pulse.delay);
    return () => clearTimeout(timer);
  }, [pulse.delay]);
  return (
    <circle r={4} fill={pulse.color} opacity={0}>
      <animateMotion
        ref={motion}
        dur={`${PULSE_MS}ms`}
        begin="indefinite"
        fill="freeze"
        path={path}
        keyPoints={pulse.reverse ? "1;0" : "0;1"}
        keyTimes="0;1"
        calcMode="linear"
      />
      <animate
        ref={fade}
        attributeName="opacity"
        values="1;1;0"
        keyTimes="0;0.8;1"
        dur={`${PULSE_MS}ms`}
        begin="indefinite"
        fill="freeze"
      />
    </circle>
  );
}

const across = (a: Point, b: Point) => {
  const mx = (a.x + b.x) / 2;
  return `M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`;
};
// Agent to agent stays in one column, so it bows out into the gap on its right instead of crossing cards.
const bow = (a: Point, b: Point) => `M${a.x},${a.y} C${a.x + 18},${a.y} ${b.x + 18},${b.y} ${b.x},${b.y}`;
// Claude's lines leave its bottom, run down the gap beside the target's column, and enter the card's near side.
const trunk = (a: Point, b: Point, gutterX: number) => {
  const y = a.y + 6;
  return `M${a.x},${a.y} L${a.x},${y} L${gutterX},${y} L${gutterX},${b.y} L${b.x},${b.y}`;
};

export function TranscriptPanel({ termId }: { termId: string }) {
  const t = useAtomValue(transcriptAtom(termId));
  const claudePid = useAtomValue(terminalStatusAtom)[termId]?.claudePid ?? null;
  const apply = useSetAtom(applyTailEventsAtom);
  const reset = useSetAtom(resetTranscriptAtom);
  const openFile = useSetAtom(openFileAtom);
  const box = useRef<HTMLDivElement>(null);
  const cardEls = useRef(new Map<string, HTMLElement>());
  const [lines, setLines] = useState<Line[]>([]);

  useEffect(() => window.claude.onTail((p) => p.termId === termId && apply(p)), [termId, apply]);

  // ponytail: keyed on claudePid, so a /clear inside the same claude keeps tailing the old session.
  useEffect(() => {
    if (!claudePid) return;
    reset(termId);
    void window.claude.tailStart(termId, claudePid);
    return () => void window.claude.tailStop(termId);
  }, [termId, claudePid, reset]);

  const cols = useMemo(() => columns(t), [t]);
  const done = useMemo(() => new Set(t.done), [t.done]);
  const active = useMemo(() => busy(t), [t]);
  const pulsing = useMemo(() => new Set(t.pulses.map((p) => p.edgeId)), [t.pulses]);
  // The card each line points at animates with that line's newest dot.
  const hits = useMemo(() => {
    const to = new Map(t.edges.map((e) => [e.id, e.to]));
    const out = new Map<string, Pulse>();
    for (const p of t.pulses) {
      const id = to.get(p.edgeId);
      if (id) out.set(id, p);
    }
    return out;
  }, [t.edges, t.pulses]);

  // Lines are drawn over the columns from the cards' live positions, so they follow scrolling.
  const measure = useCallback(() => {
    const root = box.current;
    if (!root) return;
    const origin = root.getBoundingClientRect();
    const columnOf = new Map(t.nodes.map((n) => [n.id, n.column]));
    const anchor = (id: string, side: "left" | "right" | "bottom") => {
      const el = cardEls.current.get(id);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const clip = el.closest("[data-scroll]")?.getBoundingClientRect();
      if (side === "bottom") return { x: r.left + r.width / 2 - origin.left, y: r.bottom - origin.top, seen: true };
      const mid = r.top + r.height / 2;
      const y = clip ? Math.min(Math.max(mid, clip.top + 2), clip.bottom - 2) : mid;
      return { x: (side === "left" ? r.left : r.right) - origin.left, y: y - origin.top, seen: y === mid };
    };
    const next: Line[] = [];
    for (const e of t.edges) {
      const to: Column = columnOf.get(e.to) ?? "agent";
      const from: Column = columnOf.get(e.from) ?? "agent";
      const sameColumn = from === to;
      // Agents sit leftmost, so lines enter them from the right; tools and files are entered from the left.
      const toSide = to === "agent" ? "right" : "left";
      const fromSide = from === "root" ? "bottom" : "right";
      const a = anchor(e.from, fromSide);
      const b = anchor(e.to, toSide);
      if (!a || !b) continue;
      const full = a.seen && b.seen;
      if (!full && !pulsing.has(e.id)) continue;
      const d = from === "root" ? trunk(a, b, toSide === "right" ? b.x + 12 : b.x - 12) : sameColumn ? bow(a, b) : across(a, b);
      next.push({ id: e.id, d, full });
    }
    setLines(next);
  }, [t.nodes, t.edges, pulsing]);

  useLayoutEffect(measure, [measure, cols]);

  // When a column reorders, each card slides from where it was to where it is now; lines are re-measured
  // every frame while that runs, so they stay attached.
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const next = new Map<string, number>();
    let moved = false;
    for (const [id, el] of cardEls.current) {
      const top = el.offsetTop;
      next.set(id, top);
      const before = tops.current.get(id);
      if (before === undefined || before === top) continue;
      moved = true;
      const up = before > top;
      el.style.position = "relative";
      el.style.zIndex = up ? "2" : "1";
      el.animate(
        up
          ? [{ transform: `translateY(${before - top}px)` }, { transform: "translateY(0) scale(1.04)", offset: 0.7 }, { transform: "none" }]
          : [{ transform: `translateY(${before - top}px)` }, { transform: "none" }],
        { duration: up ? 450 : 350, easing: "cubic-bezier(.2,.8,.2,1)", composite: "add" },
      ).onfinish = () => {
        el.style.zIndex = "";
      };
    }
    tops.current = next;
    if (!moved) return;
    let frame = 0;
    const end = performance.now() + 500;
    const follow = () => {
      measure();
      if (performance.now() < end) frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [cols, measure]);

  useEffect(() => {
    const root = box.current;
    if (!root) return;
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const ro = new ResizeObserver(later);
    ro.observe(root);
    root.addEventListener("scroll", later, true);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      root.removeEventListener("scroll", later, true);
    };
  }, [measure]);

  const ref = (id: string) => (el: HTMLElement | null) => {
    if (el) cardEls.current.set(id, el);
    else cardEls.current.delete(id);
  };
  const card = (c: CardNode) => (
    <Card key={c.id} card={c} done={done.has(c.id)} active={active.has(c.id)} hit={hits.get(c.id)} onRef={ref(c.id)} onOpen={() => c.file && void openFile(c.file)} />
  );

  if (!claudePid && t.nodes.length <= 1)
    return (
      <div className="h-full flex items-center justify-center text-xs" style={{ color: "var(--theme-fg-muted)" }}>
        No claude running in this terminal
      </div>
    );

  return (
    <div ref={box} className="h-full relative flex flex-col gap-3 p-2" style={{ background: "var(--theme-bg)" }}>
      <style>{`@keyframes transcript-busy {
        0%, 100% { border-color: var(--theme-border, var(--theme-fg-muted)); box-shadow: 0 0 0 0 transparent; }
        50% { border-color: var(--theme-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--theme-accent) 35%, transparent); }
      }`}</style>
      <div className="grid grid-cols-3 gap-6 shrink-0">
        <div />
        {card(cols.root)}
      </div>
      <div className="grid grid-cols-3 gap-6 flex-1 min-h-0">
        {COLUMNS.map(([key, label]) => (
          <div key={key} className="flex flex-col min-h-0 min-w-0 gap-1">
            <div className="text-[10px] uppercase tracking-wider shrink-0" style={{ color: "var(--theme-fg-muted)" }}>
              {label} {cols[key].length > 0 && cols[key].length}
            </div>
            <div data-scroll className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col gap-1.5 p-1">
              {cols[key].map(card)}
            </div>
          </div>
        ))}
      </div>
      <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible">
        {lines.map((l) => (
          <g key={l.id}>
            <path d={l.d} fill="none" stroke="var(--theme-fg-muted)" strokeWidth={1} opacity={l.full ? 0.5 : 0.25} />
            {t.pulses
              .filter((p) => p.edgeId === l.id)
              .map((p) => (
                <PulseDot key={p.id} path={l.d} pulse={p} />
              ))}
          </g>
        ))}
      </svg>
    </div>
  );
}
