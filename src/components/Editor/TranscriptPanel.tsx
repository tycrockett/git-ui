import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  PULSE_MS,
  applyTailEventsAtom,
  columns,
  resetTranscriptAtom,
  transcriptAtom,
  type CardNode,
  type Column,
  type Pulse,
} from "../../stores/transcriptStore";
import { openFileAtom, terminalStatusAtom } from "../../stores/editorStore";

const COLUMNS = [
  ["tool", "tools"],
  ["agent", "agents"],
  ["mcp", "mcp"],
] as const;

type Point = { x: number; y: number };
type Line = { id: string; d: string; full: boolean };

// A write lands when its dot arrives; a read starts as its dot leaves the card.
function hitAnimation(pulse: Pulse, el: HTMLElement): [Keyframe[], KeyframeAnimationOptions] {
  const css = getComputedStyle(el);
  const color = pulse.kind === "write" ? css.getPropertyValue("--theme-accent") : pulse.kind === "read" ? css.getPropertyValue("--theme-fg-muted") : pulse.color;
  const base = { transform: "none", boxShadow: "0 0 0 0 transparent" };
  const lit = { boxShadow: `0 0 0 2px ${color}`, background: `color-mix(in srgb, ${color} 22%, var(--theme-bg-surface))` };
  if (pulse.kind === "write")
    return [
      [base, { ...lit, transform: "scale(1.04)" }, { ...lit, transform: "scale(0.99)" }, base],
      { duration: 650, delay: PULSE_MS * 0.8, easing: "ease-out" },
    ];
  if (pulse.kind === "read")
    return [
      [base, { ...lit, transform: "translateX(3px)" }, base],
      { duration: 500, easing: "ease-out" },
    ];
  return [[base, lit, base], { duration: 500, delay: pulse.reverse ? 0 : PULSE_MS * 0.8, easing: "ease-out" }];
}

function Card({
  card,
  done,
  hit,
  onRef,
  onOpen,
}: {
  card: CardNode;
  done: boolean;
  hit?: Pulse;
  onRef: (el: HTMLElement | null) => void;
  onOpen: () => void;
}) {
  const el = useRef<HTMLDivElement | null>(null);
  const label = card.kind && card.column !== "root" ? `${card.kind}: ${card.title}` : card.title;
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
      title={card.file ?? label}
      className="shrink-0 rounded px-2 py-1.5 font-mono text-xs flex flex-col"
      style={{
        background: "var(--theme-bg-surface)",
        color: "var(--theme-fg)",
        border: `1px solid ${card.column === "root" ? "var(--theme-accent)" : "var(--theme-border, var(--theme-fg-muted))"}`,
        opacity: done ? 0.45 : 1,
        cursor: card.file ? "pointer" : "default",
      }}
    >
      <span className="truncate">{label}</span>
      {card.detail && (
        <span className="truncate text-[10px]" style={{ color: "var(--theme-fg-muted)" }}>
          {card.detail}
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
    motion.current?.beginElement();
    fade.current?.beginElement();
  }, []);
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
// Agent to agent stays in one column, so it bows out to the left instead of crossing cards.
const bow = (a: Point, b: Point) => `M${a.x},${a.y} C${a.x - 28},${a.y} ${b.x - 28},${b.y} ${b.x},${b.y}`;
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
      const fromRoot = columnOf.get(e.from) === "root";
      const toSide = to === "tool" ? "right" : "left";
      const fromSide = fromRoot ? "bottom" : to === "mcp" ? "right" : "left";
      const a = anchor(e.from, fromSide);
      const b = anchor(e.to, toSide);
      if (!a || !b) continue;
      const full = a.seen && b.seen;
      if (!full && !pulsing.has(e.id)) continue;
      const d = fromRoot ? trunk(a, b, toSide === "right" ? b.x + 12 : b.x - 12) : to === "agent" ? bow(a, b) : across(a, b);
      next.push({ id: e.id, d, full });
    }
    setLines(next);
  }, [t.nodes, t.edges, pulsing]);

  useLayoutEffect(measure, [measure, cols]);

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
    <Card key={c.id} card={c} done={done.has(c.id)} hit={hits.get(c.id)} onRef={ref(c.id)} onOpen={() => c.file && void openFile(c.file)} />
  );

  if (!claudePid && t.nodes.length <= 1)
    return (
      <div className="h-full flex items-center justify-center text-xs" style={{ color: "var(--theme-fg-muted)" }}>
        No claude running in this terminal
      </div>
    );

  return (
    <div ref={box} className="h-full relative flex flex-col gap-3 p-2" style={{ background: "var(--theme-bg)" }}>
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
