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
  Asterisk,
  Eye,
  FilePlus,
  FileText,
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
  UsersThree,
  Wrench,
  type Icon,
} from "@phosphor-icons/react";

const COLUMNS = [
  {
    key: "agent",
    label: "Agents",
    icon: UsersThree,
    color: "var(--theme-accent)",
  },
  {
    key: "tool",
    label: "Tools / Actions",
    icon: Wrench,
    color: "var(--theme-warning)",
  },
  {
    key: "file",
    label: "Files / Resources",
    icon: FileText,
    color: "var(--theme-success)",
  },
] as const;

function ago(at: number | undefined, now: number) {
  if (!at) return "";
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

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

function cardIcon(card: CardNode): Icon {
  if (card.column === "root") return Asterisk;
  if (card.id.startsWith("mcp:")) return Plug;
  if (card.column === "agent") return Robot;
  return TOOL_ICONS[card.kind ?? ""] ?? Wrench;
}

type Point = { x: number; y: number };
type Flight = { id: string; a: Point; b: Point };

// The card a plane lands on wobbles like jelly and glows in the plane's color.
function hitAnimation(pulse: Pulse, el: HTMLElement): [Keyframe[], KeyframeAnimationOptions] {
  const name = pulse.color.match(/var\((--[^)]+)\)/)?.[1];
  const color = name ? getComputedStyle(el).getPropertyValue(name) : pulse.color;
  const glow = {
    boxShadow: `0 0 0 2px ${color}`,
    background: `color-mix(in srgb, ${color} 22%, var(--theme-bg-surface))`,
  };
  const rest = { transform: "none", boxShadow: "0 0 0 0 transparent" };
  return [
    [
      rest,
      { ...glow, transform: "scale(1.07, 0.93)", offset: 0.25 },
      { ...glow, transform: "scale(0.95, 1.05)", offset: 0.4 },
      { transform: "scale(1.03, 0.97)", offset: 0.55 },
      { transform: "scale(0.99, 1.01)", offset: 0.7 },
      { transform: "scale(1.01, 0.99)", offset: 0.85 },
      rest,
    ],
    { duration: 550, delay: pulse.delay + PULSE_MS * 0.95, easing: "ease-out" },
  ];
}

// The card has room for two lines, so show the end of what was said, not the start.
const lastLines = (text: string) =>
  text
    .split("\n")
    .filter((l) => l.trim())
    .slice(-2)
    .join(" ")
    .slice(-160);

function Card({
  card: latest,
  done,
  active,
  hit,
  when,
  onRef,
  onOpen,
}: {
  card: CardNode;
  done: boolean;
  active: boolean;
  hit?: Pulse;
  when: string;
  onRef: (el: HTMLElement | null) => void;
  onOpen: () => void;
}) {
  const el = useRef<HTMLDivElement | null>(null);
  // What the card shows catches up to the transcript when the plane carrying the change lands.
  const [card, setCard] = useState(latest);
  useEffect(() => {
    const wait = hit ? hit.at + hit.delay + PULSE_MS * 0.95 - Date.now() : 0;
    if (wait <= 0) {
      setCard(latest);
      return;
    }
    const timer = setTimeout(() => setCard(latest), wait);
    return () => clearTimeout(timer);
  }, [latest, hit]);
  // Tool and file cards say what they are with the icon; agents keep their type in words.
  const label = card.column === "agent" && card.kind ? `${card.kind}: ${card.title}` : card.title;
  const CardIcon = cardIcon(card);
  useEffect(() => {
    if (hit && el.current) el.current.animate(...hitAnimation(hit, el.current));
  }, [hit]);
  const root = card.column === "root";
  const muted = { color: "var(--theme-fg-muted)" };
  return (
    <div
      ref={(node) => {
        el.current = node;
        onRef(node);
      }}
      onClick={card.file ? onOpen : undefined}
      title={[card.kind, card.file ?? label].filter(Boolean).join(" ")}
      className="shrink-0 rounded-md p-2 flex gap-2 items-start text-xs"
      style={{
        background: root
          ? "color-mix(in srgb, var(--theme-accent) 8%, var(--theme-bg-surface))"
          : "var(--theme-bg-surface)",
        color: "var(--theme-fg)",
        border: `1px solid ${root ? "var(--theme-accent)" : "var(--theme-border, var(--theme-fg-muted))"}`,
        opacity: done ? 0.45 : 1,
        cursor: card.file ? "pointer" : "default",
        animation: active ? "transcript-busy 1.4s ease-in-out infinite" : undefined,
      }}
    >
      <span
        className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center"
        style={{
          background: "color-mix(in srgb, var(--theme-fg) 7%, transparent)",
        }}
      >
        <CardIcon
          size={16}
          style={{
            color: root ? "var(--theme-accent)" : "var(--theme-fg-muted)",
          }}
        />
      </span>
      <span className="flex-1 min-w-0 flex flex-col gap-0.5">
        <span className="truncate font-medium">
          {root ? "Claude" : label}
          {root && <span style={{ color: "var(--theme-accent)" }}> (main session)</span>}
        </span>
        {card.detail && (
          <span
            className={`font-mono text-[10px] ${card.column === "tool" ? "whitespace-pre-wrap break-all line-clamp-6" : "truncate"}`}
            style={muted}
          >
            {card.detail}
          </span>
        )}
        {card.said && (
          <span title={card.said} className="line-clamp-2 text-[10px] leading-snug" style={muted}>
            {lastLines(card.said)}
          </span>
        )}
        {when && (
          <span className="self-end text-[10px]" style={muted}>
            {when}
          </span>
        )}
      </span>
    </div>
  );
}

// SMIL begin times are relative to the SVG's load, so each dot starts itself on mount.
function Plane({
  path,
  pulse,
  lag,
  scale,
  alpha,
}: {
  path: string;
  pulse: Pulse;
  lag: number;
  scale: number;
  alpha: number;
}) {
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
      <path d="M-8,-6 L8,0 L-8,6 L-4,0 Z" transform={`scale(${scale})`} fill={pulse.color} opacity={0}>
        <animateMotion
          ref={motion}
          dur={`${PULSE_MS}ms`}
          begin="indefinite"
          fill="freeze"
          path={path}
          rotate={pulse.reverse ? "auto-reverse" : "auto"}
          keyPoints={pulse.reverse ? "1;0" : "0;1"}
          keyTimes="0;1"
          calcMode="linear"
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

// Flies like a plane: banks out wide from a's center and comes in to land on b's center.
// side picks which way it banks, so two dots on one route don't overlap.
function flightPath(a: Point, b: Point, side: 1 | -1) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy * side;
  const ny = ux * side;
  const bank = Math.max(40, len * 0.35);
  const c1 = `${a.x + ux * len * 0.25 + nx * bank},${a.y + uy * len * 0.25 + ny * bank}`;
  const c2 = `${b.x - ux * len * 0.25 + nx * bank * 0.6},${b.y - uy * len * 0.25 + ny * bank * 0.6}`;
  return `M${a.x},${a.y} C${c1} ${c2} ${b.x},${b.y}`;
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
  // Re-renders every 15s so "2m ago" keeps counting while nothing new arrives.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const done = useMemo(() => new Set(t.done), [t.done]);
  const active = useMemo(() => busy(t), [t]);
  const pulsing = useMemo(() => new Set(t.pulses.map((p) => p.edgeId)), [t.pulses]);
  // Each card animates with the newest plane that lands on it: the target going out, the source coming back.
  const hits = useMemo(() => {
    const ends = new Map(t.edges.map((e) => [e.id, e]));
    const out = new Map<string, Pulse>();
    for (const p of t.pulses) {
      const e = ends.get(p.edgeId);
      if (e) out.set(p.reverse ? e.from : e.to, p);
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
          ? [
              { transform: `translateY(${before - top}px)` },
              { transform: "translateY(0) scale(1.04)", offset: 0.7 },
              { transform: "none" },
            ]
          : [{ transform: `translateY(${before - top}px)` }, { transform: "none" }],
        {
          duration: up ? 450 : 350,
          easing: "cubic-bezier(.2,.8,.2,1)",
          composite: "add",
        },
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
    <Card
      key={c.id}
      card={c}
      done={done.has(c.id)}
      active={active.has(c.id)}
      hit={hits.get(c.id)}
      when={ago(t.seenAt[c.id], now)}
      onRef={ref(c.id)}
      onOpen={() => c.file && void openFile(c.file)}
    />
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
      <div className="grid grid-cols-3 gap-3 flex-1 min-h-0">
        {COLUMNS.map(({ key, label, icon: ColumnIcon, color }) => {
          const list = key === "agent" ? [cols.root, ...cols.agent] : cols[key];
          return (
            <div
              key={key}
              className="flex flex-col min-h-0 min-w-0 rounded-lg"
              style={{
                background: `color-mix(in srgb, ${color} 5%, var(--theme-bg))`,
                border: `1px solid color-mix(in srgb, ${color} 25%, transparent)`,
              }}
            >
              <div className="flex items-center gap-2 px-3 py-2 shrink-0">
                <ColumnIcon size={16} style={{ color }} />
                <span className="text-xs font-medium" style={{ color }}>
                  {label}
                </span>
                <span
                  className="text-[10px] px-1.5 rounded"
                  style={{
                    color: "var(--theme-fg-muted)",
                    border: "1px solid var(--theme-border, var(--theme-fg-muted))",
                  }}
                >
                  {list.length}
                </span>
              </div>
              <div
                data-scroll
                className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col gap-1.5 px-2 pb-2 pt-0.5"
                // "safe" falls back to the top once a column overflows, so its first cards stay reachable.
                style={{ justifyContent: "safe center" }}
              >
                {list.map(card)}
              </div>
            </div>
          );
        })}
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
