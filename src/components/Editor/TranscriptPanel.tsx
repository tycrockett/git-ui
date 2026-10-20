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
type Flight = { id: string; a: Point; b: Point };

// A dot running forward lights its card on arrival; one running back lights it as it leaves.
function hitAnimation(pulse: Pulse, el: HTMLElement): [Keyframe[], KeyframeAnimationOptions] {
  const [frames, opts] = hitFrames(pulse, el);
  return [frames, { ...opts, delay: pulse.delay + (pulse.reverse ? 0 : PULSE_MS * 0.95) }];
}

function hitFrames(pulse: Pulse, el: HTMLElement): [Keyframe[], KeyframeAnimationOptions] {
  const css = getComputedStyle(el);
  const color = pulse.kind === "write" ? css.getPropertyValue("--theme-warning") : pulse.kind === "read" ? css.getPropertyValue("--theme-info") : pulse.color;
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
function Plane({ path, pulse, lag, scale, alpha }: { path: string; pulse: Pulse; lag: number; scale: number; alpha: number }) {
  const motion = useRef<SVGAnimateMotionElement>(null);
  const fade = useRef<SVGAnimateElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      motion.current?.beginElement();
      fade.current?.beginElement();
    }, pulse.delay + lag);
    return () => clearTimeout(timer);
  }, [pulse.delay, lag]);
  return (
    <g opacity={alpha}>
      <path d="M-4,-3 L4,0 L-4,3 L-2,0 Z" transform={`scale(${scale})`} fill={pulse.color} opacity={0}>
        <animateMotion
          ref={motion}
          dur={`${PULSE_MS}ms`}
          begin="indefinite"
          fill="freeze"
          path={path}
          rotate={pulse.reverse ? "auto-reverse" : "auto"}
          keyPoints={pulse.reverse ? "1;0" : "0;1"}
          keyTimes="0;1"
          calcMode="spline"
          keySplines="0.4 0 0.2 1"
        />
        <animate
          ref={fade}
          attributeName="opacity"
          values="1;1;0"
          keyTimes="0;0.9;1"
          dur={`${PULSE_MS}ms`}
          begin="indefinite"
          fill="freeze"
        />
      </path>
    </g>
  );
}

// A small plane with two fading copies trailing it along the same flight.
function PulseDot({ path, pulse }: { path: string; pulse: Pulse }) {
  return (
    <>
      <Plane path={path} pulse={pulse} lag={80} scale={0.55} alpha={0.25} />
      <Plane path={path} pulse={pulse} lag={40} scale={0.75} alpha={0.5} />
      <Plane path={path} pulse={pulse} lag={0} scale={1} alpha={1} />
    </>
  );
}

// Flies like a plane: banks out wide from a's center, enters a holding circle around b,
// and spirals in to b's center. side picks which way it banks, so two dots on one route don't overlap.
function flightPath(a: Point, b: Point, side: 1 | -1) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy * side;
  const ny = ux * side;
  const R = 18;
  const bank = Math.max(40, len * 0.35);
  const at = (r: number) => `${b.x + nx * r},${b.y + ny * r}`;
  const c1 = `${a.x + ux * len * 0.25 + nx * bank},${a.y + uy * len * 0.25 + ny * bank}`;
  const c2 = `${b.x + nx * R - ux * len * 0.25 + nx * bank * 0.6},${b.y + ny * R - uy * len * 0.25 + ny * bank * 0.6}`;
  // Same turning direction as the bank, so the spiral continues the curve it arrived on.
  const sweep = side === -1 ? 1 : 0;
  return (
    `M${a.x},${a.y} C${c1} ${c2} ${at(R)}` +
    ` A${(R + 10) / 2},${(R + 10) / 2} 0 0 ${sweep} ${at(-10)}` +
    ` A7,7 0 0 ${sweep} ${at(4)}` +
    ` A2,2 0 0 ${sweep} ${b.x},${b.y}`
  );
}

export function TranscriptPanel({ termId }: { termId: string }) {
  const t = useAtomValue(transcriptAtom(termId));
  const claudePid = useAtomValue(terminalStatusAtom)[termId]?.claudePid ?? null;
  const apply = useSetAtom(applyTailEventsAtom);
  const reset = useSetAtom(resetTranscriptAtom);
  const openFile = useSetAtom(openFileAtom);
  const box = useRef<HTMLDivElement>(null);
  const cardEls = useRef(new Map<string, HTMLElement>());
  const [flights, setFlights] = useState<Flight[]>([]);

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
    // A card's center, held inside its column's visible area so a scrolled-off card is reached at the edge.
    const center = (id: string) => {
      const el = cardEls.current.get(id);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const clip = el.closest("[data-scroll]")?.getBoundingClientRect();
      const mid = r.top + r.height / 2;
      const y = clip ? Math.min(Math.max(mid, clip.top + 2), clip.bottom - 2) : mid;
      return { x: r.left + r.width / 2 - origin.left, y: y - origin.top };
    };
    const next: Flight[] = [];
    for (const e of t.edges) {
      if (!pulsing.has(e.id)) continue;
      const a = center(e.from);
      const b = center(e.to);
      if (a && b) next.push({ id: e.id, a, b });
    }
    setFlights(next);
  }, [t.nodes, t.edges, pulsing]);

  useLayoutEffect(measure, [measure, cols]);

  // When a column reorders, each card slides from where it was to where it is now; flights are re-measured
  // every frame while that runs, so dots in the air still land on their card.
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
        {flights.flatMap((f) =>
          t.pulses
            .filter((p) => p.edgeId === f.id)
            .map((p) => <PulseDot key={p.id} path={flightPath(f.a, f.b, p.id % 2 ? 1 : -1)} pulse={p} />),
        )}
      </svg>
    </div>
  );
}
