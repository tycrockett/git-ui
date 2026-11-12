import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  COLORS,
  PULSE_MS,
  busy,
  columns,
  diamondRows,
  settle,
  transcriptAtom,
  type CardNode,
  type Chip,
  type Pulse,
  type Task,
  type Transcript,
} from "../../stores/transcriptStore";
import { claudePidOf, openFileAtom, terminalStatusAtom } from "../../stores/editorStore";
import {
  ArrowsInSimple,
  ArrowsOutSimple,
  Asterisk,
  Brain,
  Coins,
  Cpu,
  CursorText,
  Eye,
  FileCode,
  FileCss,
  FileHtml,
  FileImage,
  FileJs,
  FileMd,
  FilePlus,
  FilePy,
  FileText,
  FileTs,
  FileTsx,
  Folder,
  FolderOpen,
  GitBranch,
  GithubLogo,
  Globe,
  Lightning,
  ListChecks,
  MagnifyingGlass,
  MapTrifold,
  Notebook,
  Package,
  PencilSimple,
  Plug,
  Question,
  Robot,
  Sparkle,
  Terminal,
  User,
  Wrench,
  type Icon,
} from "@phosphor-icons/react";

const ROWS = 3;
// Tailwind's w-12 tile in px; the root font-size is 75%, so rem-based sizes are read, not assumed.
const tilePx = () => 3 * parseFloat(getComputedStyle(document.documentElement).fontSize);
// Room right of each agent card for its dot cluster.
const DOTS = 56;
// Main's card width in mini; its height is half, like the full view's.
const MINI_BIG = 180;
const MINI_GAP = 56;
// Tightest an overflowing agent column may stack over the one before it.
const MIN_STEP = 32;

const COLUMNS = [
  { key: "agent", label: "Agents", color: "var(--tx-agent)" },
  { key: "tool", label: "Tools / Actions", color: "var(--tx-tool)" },
  { key: "file", label: "Files / Resources", color: "var(--tx-file)" },
] as const;
type Band = (typeof COLUMNS)[number]["key"];

// The panel's palette, derived from the active theme so it reads as a dark dashboard on dark themes and stays legible on light ones.
export const TOKENS = {
  "--tx-canvas": "color-mix(in srgb, var(--theme-bg) 88%, black)",
  "--tx-card": "color-mix(in srgb, var(--theme-bg-surface) 96%, var(--theme-fg))",
  "--tx-card-hover": "color-mix(in srgb, var(--theme-bg-surface) 92%, var(--theme-fg))",
  "--tx-line": "color-mix(in srgb, var(--theme-fg) 6%, transparent)",
  "--tx-line-hover": "color-mix(in srgb, var(--theme-fg) 12%, transparent)",
  // Mixed toward the background rather than fixed greys, so the three text levels hold on light themes too.
  "--tx-text": "var(--theme-fg)",
  "--tx-text-2": "color-mix(in srgb, var(--theme-fg) 62%, var(--theme-bg))",
  "--tx-text-3": "color-mix(in srgb, var(--theme-fg) 48%, var(--theme-bg))",
  "--tx-shadow": "0 1px 2px rgb(0 0 0 / 0.2), 0 2px 6px rgb(0 0 0 / 0.12)",
  "--tx-agent": "color-mix(in srgb, var(--theme-accent) 70%, #7c6cf0)",
  "--tx-tool": "var(--theme-warning)",
  "--tx-file": "var(--theme-success)",
} as React.CSSProperties;

const CARD_COLOR: Record<CardNode["column"], string> = {
  root: "var(--theme-accent)",
  agent: "var(--tx-agent)",
  tool: "var(--tx-tool)",
  file: "var(--tx-file)",
};

export const STYLES = `
  .transcript-card {
    background-image: linear-gradient(180deg, color-mix(in srgb, white 2.5%, transparent), transparent);
    transition: background-color 0.15s, border-color 0.15s;
  }
  .transcript-card:hover { background-color: var(--tx-card-hover) !important; border-color: var(--tx-line-hover) !important; }
  @keyframes transcript-busy {
    0%, 100% { box-shadow: var(--tx-shadow), 0 0 0 1px color-mix(in srgb, var(--theme-accent) 25%, transparent); }
    50% { box-shadow: var(--tx-shadow), 0 0 0 1px color-mix(in srgb, var(--theme-accent) 45%, transparent), 0 0 14px color-mix(in srgb, var(--theme-accent) 25%, transparent); }
  }
  @keyframes transcript-trail {
    0% { opacity: 0; }
    15% { opacity: 0.45; }
    100% { opacity: 0; }
  }
  @keyframes transcript-spark {
    from { opacity: 1; stroke-dashoffset: 30; }
    to { opacity: 0; stroke-dashoffset: -100; }
  }
  @keyframes transcript-wait {
    0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--dot) 70%, transparent); }
    50% { box-shadow: 0 0 10px 4px color-mix(in srgb, var(--dot) 35%, transparent); }
  }
  @keyframes transcript-flow {
    to { stroke-dashoffset: 12; }
  }
`;

const CONFETTI = ["var(--theme-accent)", "var(--theme-success)", "var(--theme-warning)", "var(--theme-info)", "var(--theme-error)"];

function confetti(el: HTMLElement) {
  for (let i = 0; i < 16; i++) {
    const bit = document.createElement("span");
    const angle = Math.random() * Math.PI * 2;
    const reach = 30 + Math.random() * 50;
    Object.assign(bit.style, {
      position: "absolute",
      left: "50%",
      top: "50%",
      width: "5px",
      height: "8px",
      borderRadius: "1px",
      background: CONFETTI[i % CONFETTI.length],
      pointerEvents: "none",
    });
    el.appendChild(bit);
    bit.animate(
      [
        { transform: "translate(-50%, -50%) rotate(0)", opacity: 1 },
        {
          transform: `translate(${Math.cos(angle) * reach}px, ${Math.sin(angle) * reach + 20}px) rotate(${Math.random() * 720}deg)`,
          opacity: 0,
        },
      ],
      { duration: 900 + Math.random() * 300, easing: "cubic-bezier(.2,.7,.4,1)" },
    ).onfinish = () => bit.remove();
  }
}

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

const PROGRAM_ICONS: Record<string, Icon> = {
  git: GitBranch,
  npm: Package,
  npx: Package,
  yarn: Package,
  pnpm: Package,
  node: FileJs,
  grep: MagnifyingGlass,
  rg: MagnifyingGlass,
  ls: FolderOpen,
  find: FolderOpen,
};

const AGENT_ICONS: Record<string, Icon> = {
  Plan: MapTrifold,
  claude: Asterisk,
};

const FILE_ICONS: Record<string, Icon> = {
  ts: FileTs,
  tsx: FileTsx,
  js: FileJs,
  mjs: FileJs,
  cjs: FileJs,
  md: FileMd,
  json: FileCode,
  css: FileCss,
  html: FileHtml,
  py: FilePy,
  png: FileImage,
  jpg: FileImage,
  jpeg: FileImage,
  gif: FileImage,
  svg: FileImage,
};

function fileIcon(file: string): Icon {
  const name = file.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  // Shell paths include folders, and a name with no extension is almost always one.
  if (dot <= 0) return Folder;
  return FILE_ICONS[name.slice(dot + 1).toLowerCase()] ?? FileText;
}

export function cardIcon(card: CardNode): Icon {
  if (card.column === "root") return Asterisk;
  if (card.id.startsWith("mcp:")) return Plug;
  if (card.column === "agent") return AGENT_ICONS[card.kind ?? ""] ?? Robot;
  if (card.id === "user") return User;
  if (card.id === "tasks") return ListChecks;
  if (card.id.startsWith("web:")) return Globe;
  if (card.id.startsWith("skill:")) return Sparkle;
  if (card.file) return fileIcon(card.file);
  if (card.kind === "Bash") return PROGRAM_ICONS[card.title] ?? Terminal;
  return TOOL_ICONS[card.kind ?? ""] ?? Wrench;
}

type Point = { x: number; y: number };
type Flight = { id: string; a: Point; b: Point };

// The card a plane lands on wobbles like jelly and glows in the plane's color.
function hitAnimation(pulse: Pulse, el: HTMLElement, ms: number): [Keyframe[], KeyframeAnimationOptions] {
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
    { duration: 550, delay: pulse.delay + ms * 0.95, easing: "ease-out" },
  ];
}

// A mini tile's icon is thrown into the far wall by the landing plane, rebounds, and settles back in the middle.
function knockAnimation(pulse: Pulse, dir: Point, ms: number): [Keyframe[], KeyframeAnimationOptions] {
  const at = (k: number) => `translate(${dir.x * k}px, ${dir.y * k}px)`;
  const squash = `scale(${1 - Math.abs(dir.x) * 0.2}, ${1 - Math.abs(dir.y) * 0.2})`;
  return [
    [
      { transform: "none" },
      { transform: `${at(6)} ${squash}`, offset: 0.18 },
      { transform: at(-3), offset: 0.42 },
      { transform: at(1.5), offset: 0.64 },
      { transform: at(-0.5), offset: 0.82 },
      { transform: "none" },
    ],
    { duration: 650, delay: pulse.delay + ms * 0.95, easing: "ease-out" },
  ];
}

// The card has room for one line, so show the end of what was said, not the start.
const lastLines = (text: string) =>
  text
    .split("\n")
    .filter((l) => l.trim())
    .slice(-1)
    .join(" ")
    .slice(-160);

function Card({
  card: latest,
  done,
  active,
  hit,
  knock,
  ms = PULSE_MS,
  when,
  enter,
  sink = 0,
  mini = false,
  onRef,
  onOpen,
}: {
  card: CardNode;
  done: boolean;
  active: boolean;
  hit?: Pulse;
  // Which way the landing plane was flying, so a mini tile's icon is thrown that way.
  knock?: Point;
  ms?: number;
  when: string;
  // False when the card only moved (grid ↔ deck), so it slides in instead of popping in.
  enter: boolean;
  sink?: number;
  // An icon-only square that grows to full size while its slot is hovered.
  mini?: boolean;
  onRef: (el: HTMLElement | null) => void;
  onOpen?: () => void;
}) {
  const el = useRef<HTMLDivElement | null>(null);
  const iconEl = useRef<HTMLSpanElement | null>(null);
  // What the card shows catches up to the transcript when the plane carrying the change lands.
  const [card, setCard] = useState(latest);
  useEffect(() => {
    const wait = hit ? hit.at + hit.delay + ms * 0.95 - Date.now() : 0;
    if (wait <= 0) {
      setCard(latest);
      return;
    }
    const timer = setTimeout(() => setCard(latest), wait);
    return () => clearTimeout(timer);
  }, [latest, hit, ms]);
  // Tool and file cards say what they are with the icon; agents keep their type in words.
  const label = card.column === "agent" && card.kind ? `${card.kind}: ${card.title}` : card.title;
  const CardIcon = cardIcon(card);
  useEffect(() => {
    if (hit && el.current) el.current.animate(...hitAnimation(hit, el.current, ms));
    if (hit && mini && knock && iconEl.current?.firstElementChild) iconEl.current.firstElementChild.animate(...knockAnimation(hit, knock, ms));
  }, [hit]);
  useEffect(() => {
    if (!enter) return;
    el.current?.animate(
      [
        { transform: "scale(0.6)", opacity: 0 },
        { transform: "scale(1.08)", opacity: 1, offset: 0.6 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 400, easing: "cubic-bezier(.2,.8,.2,1)" },
    );
  }, []);
  // Only a finish seen live celebrates, not agents already done when the panel opens.
  const wasDone = useRef(done);
  useEffect(() => {
    if (done && !wasDone.current && el.current) confetti(el.current);
    wasDone.current = done;
  }, [done]);
  const root = card.column === "root";
  const tint = CARD_COLOR[card.column];
  return (
    <div
      ref={(node) => {
        el.current = node;
        onRef(node);
      }}
      onClick={onOpen}
      title={[card.kind, card.file ?? label].filter(Boolean).join(" ")}
      className={`transcript-card relative shrink-0 overflow-hidden flex flex-row gap-2 leading-[1.35] ${mini ? "w-12 h-12 p-1 items-center justify-center group-hover:w-(--card-w) group-hover:h-(--card-h) group-hover:p-3 group-hover:items-start group-hover:justify-start" : "p-3 items-start"}`}
      style={{
        borderRadius: 10,
        backgroundColor: root
          ? "color-mix(in srgb, var(--theme-accent) 10%, var(--tx-card))"
          : active
            ? "var(--tx-card-hover)"
            : "var(--tx-card)",
        border: `1px solid ${root ? "transparent" : "var(--tx-line)"}`,
        boxShadow: "var(--tx-shadow)",
        color: "var(--tx-text)",
        opacity: done ? 0.7 : 1,
        transform: sink ? `translateY(${sink * 7}px) scale(${1 - sink * 0.05})` : undefined,
        transition: "background-color 0.15s, border-color 0.15s, transform 200ms cubic-bezier(.34,1.45,.5,1), width 150ms, height 150ms, padding 150ms",
        cursor: onOpen ? "pointer" : "default",
        animation: active ? "transcript-busy 1.4s ease-in-out infinite" : undefined,
      }}
    >
      <span
        ref={iconEl}
        className={`shrink-0 flex items-center justify-center ${mini ? "w-full h-full group-hover:w-10 group-hover:h-10 transition-[width,height] duration-150" : "w-10 h-10"}`}
        style={{ borderRadius: 8, background: `color-mix(in srgb, ${tint} 14%, transparent)` }}
      >
        <CardIcon size={22} style={{ color: tint }} />
      </span>
      <span className={`flex-1 min-w-0 min-h-0 overflow-hidden flex-col gap-px ${mini ? "hidden group-hover:flex" : "flex"}`}>
        <span className="flex items-baseline gap-2 min-w-0">
          <span className="truncate flex-1 text-[9.35px] font-semibold">
            {/* A terminal's own transcript calls its root "claude"; the merged one names itself. */}
            {root ? (card.title === "claude" ? "Claude" : card.title) : label}
            {root && card.title === "claude" && <span style={{ color: "var(--theme-accent)" }}> (main session)</span>}
          </span>
        </span>
        {card.branch && (
          <span className="flex items-center gap-1 min-w-0 font-mono text-[9.35px]" style={{ color: tint }}>
            <GitBranch size={10} className="shrink-0" />
            <span className="truncate">{card.branch}</span>
          </span>
        )}
        {card.detail && !root && (
          <span
            className="font-mono text-[9.35px] truncate"
            style={{ color: "var(--tx-text-2)" }}
          >
            {card.detail}
          </span>
        )}
        {card.said && (
          <span title={card.said} className="truncate text-[9.35px]" style={{ color: "var(--tx-text-2)" }}>
            {lastLines(card.said)}
          </span>
        )}
        {when && (
          <span className="text-[9.35px]" style={{ color: "var(--tx-text-3)" }}>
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
  ms,
  lag,
  scale,
  alpha,
}: {
  path: string;
  pulse: Pulse;
  ms: number;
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
          dur={`${ms}ms`}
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
          dur={`${ms}ms`}
          begin="indefinite"
          fill="freeze"
        />
      </path>
    </g>
  );
}

// A small plane with two fading copies trailing it along the same flight.
function PulseDot({ path, pulse, ms }: { path: string; pulse: Pulse; ms: number }) {
  return (
    <>
      <Plane path={path} pulse={pulse} ms={ms} lag={80} scale={0.55} alpha={0.25} />
      <Plane path={path} pulse={pulse} ms={ms} lag={40} scale={0.75} alpha={0.5} />
      <Plane path={path} pulse={pulse} ms={ms} lag={0} scale={1} alpha={1} />
    </>
  );
}

const CHIP_LOOK: Record<Chip["kind"], { icon: Icon; color: string }> = {
  hook: { icon: Lightning, color: "var(--theme-warning)" },
  memory: { icon: Brain, color: "var(--theme-info)" },
  ide: { icon: CursorText, color: "var(--theme-accent)" },
  pr: { icon: GithubLogo, color: "var(--theme-success)" },
  model: { icon: Cpu, color: "color-mix(in srgb, var(--theme-info) 50%, var(--theme-error))" },
  cost: { icon: Coins, color: "color-mix(in srgb, var(--theme-warning) 50%, var(--theme-error))" },
};

// Twice a task dot. Bursts in the first time it shows up live and pops each time it's seen again.
function ChipSquare({ chip }: { chip: Chip }) {
  const el = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    const first = !mounted.current;
    mounted.current = true;
    // A replayed session's chips appear quietly.
    if (!el.current || Date.now() - chip.at > 5000) return;
    if (first) confetti(el.current);
    else
      el.current.animate([{ transform: "none" }, { transform: "scale(1.2)", offset: 0.3 }, { transform: "none" }], {
        duration: 300,
        easing: "cubic-bezier(.3,.7,.3,1)",
      });
  }, [chip.count, chip.at]);
  const { icon: Glyph, color } = CHIP_LOOK[chip.kind];
  const counted = chip.kind !== "model" && chip.kind !== "cost" && chip.count > 1;
  return (
    <div
      ref={el}
      onClick={chip.url ? () => window.open(chip.url) : undefined}
      className={`group relative w-10 h-10 rounded-[8px] flex items-center justify-center ${chip.url ? "cursor-pointer" : ""}`}
      style={{ background: "var(--tx-card)", border: `1.5px solid ${color}`, boxShadow: "var(--tx-shadow)" }}
    >
      <Glyph size={18} weight="bold" color={color} />
      {counted && (
        <span
          className="absolute -top-2.5 -right-2.5 min-w-4 h-4 px-1 rounded-full flex items-center justify-center text-[9px] font-bold"
          style={{ background: color, color: "var(--tx-canvas)" }}
        >
          {chip.count}
        </span>
      )}
      <span
        className="absolute top-full left-0 mt-2 z-30 px-2 py-1 rounded-md whitespace-nowrap text-[10px] leading-tight pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity flex flex-col"
        style={{ background: "var(--tx-card)", border: "1px solid var(--tx-line-hover)", boxShadow: "var(--tx-shadow)", color: "var(--tx-text)" }}
      >
        {chip.title}
        {chip.detail && <span style={{ color: "var(--tx-text-3)" }}>{chip.detail}</span>}
      </span>
    </div>
  );
}

// A spark's flight: out along angle, bending down by drop; the dash slides along it so the streak always points where it's going.
function sparkArc(from: Point, angle: number, reach: number, drop: number) {
  const dx = Math.cos(angle) * reach;
  const dy = Math.sin(angle) * reach;
  return `M${from.x} ${from.y} Q${from.x + dx * 0.6} ${from.y + dy * 0.6} ${from.x + dx} ${from.y + dy + drop}`;
}

function Ember({ path, pulse, ms, k, seed }: { path: string; pulse: Pulse; ms: number; k: number; seed: number }) {
  const motion = useRef<SVGAnimateMotionElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => motion.current?.beginElement(), pulse.delay);
    return () => clearTimeout(timer);
  }, [pulse.delay]);
  const angle = Math.PI + (seed - 0.5);
  const reach = 10 + ((seed * 7.3) % 1) * 18;
  const drop = (((seed * 3.7) % 1) - 0.5) * 12;
  return (
    <g>
      <animateMotion
        ref={motion}
        dur={`${Math.max(1, ms * k)}ms`}
        begin="indefinite"
        fill="freeze"
        path={path}
        rotate={pulse.reverse ? "auto-reverse" : "auto"}
        keyPoints={pulse.reverse ? `1;${1 - k}` : `0;${k}`}
        keyTimes="0;1"
        calcMode="linear"
      />
      <path
        d={sparkArc({ x: -6, y: 0 }, angle, reach, drop)}
        fill="none"
        pathLength={100}
        strokeDasharray="30 100"
        stroke={pulse.color}
        strokeWidth={1 + seed * 0.6}
        strokeLinecap="round"
        style={{
          opacity: 0,
          animation: `transcript-spark ${350 + seed * 350}ms ease-out ${pulse.delay + ms * k}ms forwards`,
        }}
      />
    </g>
  );
}

function FlightSparks({ path, pulse, ms }: { path: string; pulse: Pulse; ms: number }) {
  return (
    <>
      {Array.from({ length: 36 }, (_, i) => (
        <Ember key={i} path={path} pulse={pulse} ms={ms} k={(i + 1) / 38} seed={((pulse.id + i) * 0.618) % 1} />
      ))}
    </>
  );
}

// The route fades in behind the plane and lingers a moment after it lands.
function Trail({ path, pulse }: { path: string; pulse: Pulse }) {
  return (
    <path
      d={path}
      fill="none"
      stroke={pulse.color}
      strokeWidth={1.5}
      strokeDasharray="3 5"
      strokeLinecap="round"
      style={{ opacity: 0, animation: `transcript-trail ${PULSE_MS * 3}ms ease-out ${pulse.delay}ms forwards` }}
    />
  );
}

// A burst of sparks where the plane touches down.
function Sparks({ at, pulse, ms }: { at: Point; pulse: Pulse; ms: number }) {
  return (
    <>
      {Array.from({ length: 8 }, (_, i) => {
        const angle = (i / 8) * Math.PI * 2;
        return (
          <path
            key={i}
            d={sparkArc(at, angle, 26, 8)}
            fill="none"
            pathLength={100}
            strokeDasharray="30 100"
            stroke={pulse.color}
            strokeWidth={1.4}
            strokeLinecap="round"
            style={{
              opacity: 0,
              filter: `drop-shadow(0 0 3px ${pulse.color})`,
              animation: `transcript-spark 500ms ease-out ${pulse.delay + ms * 0.95}ms forwards`,
            }}
          />
        );
      })}
    </>
  );
}

// One of a card's tool calls still waiting on its result; out and back are the planes that fly from and to it.
// agent is set on a spawn: the dot morphs into that agent's card instead of waiting on a result.
// message is set on a plane with no call behind it: the dot waits for the next plane back on its edge.
// A dot left waiting this long quivers, swells and pops itself.
const STALE_MS = 30_000;
const QUIVER_MS = 2_500;

// prompt marks the dot a sent prompt drops out of main; it pops on main's next event, once the prompt is picked up.
// task is a background shell or Monitor: a square that stays until the task ends.
type Dot = { id: string; owner: string; prompt?: boolean; seen?: number; edge: string; color: string; out?: number; gone?: boolean; back?: Pulse; agent?: string; message?: boolean; task?: Task };

function CallDot({
  dot,
  start,
  from,
  ms,
  onRef,
  onPlace,
  onGone,
  onPop,
  onExpire,
  icon: DotIcon,
  target,
  stage,
}: {
  dot: Dot;
  icon: Icon;
  start: Point;
  from: Point;
  ms?: number;
  target: (id: string) => HTMLElement | undefined;
  stage: HTMLElement | null;
  onRef: (el: HTMLElement | null) => void;
  onPlace: (id: string, place: ((p: Point) => void) | null) => void;
  onGone: (id: string) => void;
  onPop: (id: string) => void;
  onExpire: (id: string) => void;
}) {
  const wrap = useRef<HTMLSpanElement>(null);
  const ball = useRef<HTMLSpanElement>(null);
  const line = useRef<SVGSVGElement>(null);
  const path = useRef<SVGPathElement>(null);
  // The cluster moves every frame, so the dot is placed straight on the DOM instead of through a render.
  useLayoutEffect(() => {
    onPlace(dot.id, (p) => {
      if (wrap.current) Object.assign(wrap.current.style, { left: `${p.x}px`, top: `${p.y}px` });
      path.current?.setAttribute("d", `M${from.x},${from.y} L${p.x},${p.y}`);
    });
    return () => onPlace(dot.id, null);
  }, [dot.id, from.x, from.y, onPlace]);
  useEffect(() => {
    ball.current?.animate(
      [{ transform: "scale(0)" }, { transform: "scale(1.6)", offset: 0.6 }, { transform: "none" }],
      { duration: 300, easing: "cubic-bezier(.2,.8,.2,1)" },
    );
  }, []);
  // The new agent's card stays hidden until the dot grows into it; a layout effect so it never paints first.
  useLayoutEffect(() => {
    const card = dot.agent && target(dot.agent);
    if (!card) return;
    card.style.visibility = "hidden";
    return () => void (card.style.visibility = "");
  }, [dot.agent, target]);
  useEffect(() => {
    if (!dot.agent) return;
    const timer = setTimeout(() => {
      const card = target(dot.agent!);
      const dotEl = ball.current;
      if (!card || !dotEl || !stage) return onGone(dot.id);
      const origin = stage.getBoundingClientRect();
      const a = dotEl.getBoundingClientRect();
      const b = card.getBoundingClientRect();
      const ghost = document.createElement("div");
      Object.assign(ghost.style, {
        position: "absolute",
        left: `${b.left - origin.left}px`,
        top: `${b.top - origin.top}px`,
        width: `${b.width}px`,
        height: `${b.height}px`,
        transformOrigin: "0 0",
        pointerEvents: "none",
        zIndex: "20",
      });
      stage.appendChild(ghost);
      dotEl.style.opacity = "0";
      line.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" });
      ghost.animate(
        [
          {
            transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`,
            borderRadius: "50%",
            background: dot.color,
          },
          { transform: "none", borderRadius: "10px", background: "var(--tx-card)" },
        ],
        { duration: 550, easing: "cubic-bezier(.5,0,.2,1)" },
      ).onfinish = () => {
        card.style.visibility = "";
        ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150 }).onfinish = () => ghost.remove();
        onGone(dot.id);
      };
    }, 500);
    return () => clearTimeout(timer);
  }, [dot.agent, dot.id, dot.color, target, stage, onGone]);
  const { gone, back } = dot;
  const task = !!dot.task;
  useEffect(() => {
    if (gone || dot.agent || dot.prompt || task) return;
    let quiver: Animation | undefined;
    const timer = setTimeout(() => {
      const shake = Array.from({ length: 24 }, (_, i) => {
        const k = i / 23;
        const r = 0.5 + k * 1.5;
        return { transform: `translate(${(Math.random() - 0.5) * 2 * r}px, ${(Math.random() - 0.5) * 2 * r}px) scale(${1 + k * 0.6})` };
      });
      quiver = ball.current?.animate(shake, { duration: QUIVER_MS, easing: "ease-in", fill: "forwards" });
      if (quiver) quiver.onfinish = () => onExpire(dot.id);
      else onExpire(dot.id);
    }, STALE_MS);
    return () => {
      clearTimeout(timer);
      if (quiver?.playState !== "finished") quiver?.cancel();
    };
  }, [gone, dot.agent, dot.id, task, onExpire]);
  useEffect(() => {
    if (!gone) return;
    // A plane whose card isn't on screen is never measured, so it falls back to the default flight time.
    const wait = back ? back.at + back.delay + (ms ?? PULSE_MS) * 0.95 - Date.now() : 0;
    let done: ReturnType<typeof setTimeout>;
    const pop = setTimeout(() => {
      if (wrap.current) confetti(wrap.current);
      onPop(dot.id);
      const out = { duration: 250, easing: "ease-out", fill: "forwards" } as const;
      ball.current?.animate([{ opacity: 1 }, { transform: "scale(1.8)", opacity: 0 }], out);
      line.current?.animate([{ opacity: 1 }, { opacity: 0 }], out);
      done = setTimeout(() => onGone(dot.id), 1300);
    }, Math.max(0, wait));
    return () => {
      clearTimeout(pop);
      clearTimeout(done);
    };
  }, [gone, back, ms, dot.id, onGone, onPop]);
  return (
    <>
      <svg ref={line} className="absolute left-0 top-0 w-px h-px overflow-visible pointer-events-none">
        <path
          ref={path}
          d={`M${from.x},${from.y} L${start.x},${start.y}`}
          stroke={dot.color}
          strokeWidth={1.5}
          strokeDasharray="2 4"
          strokeLinecap="round"
          opacity={0.6}
          style={{ animation: "transcript-flow 0.6s linear infinite" }}
        />
      </svg>
      <span ref={wrap} className="absolute pointer-events-none" style={{ left: start.x, top: start.y }}>
        <span
          ref={(el) => {
            ball.current = el;
            onRef(el);
          }}
          className={`absolute flex items-center justify-center w-5 h-5 -left-2.5 -top-2.5 ${dot.task ? "rounded-[4px] pointer-events-auto" : "rounded-full"}`}
          title={dot.task && [dot.task.title, dot.task.detail, dot.task.said].filter(Boolean).join("\n")}
          style={
            {
              background: dot.task ? "var(--tx-card)" : dot.color,
              border: dot.task ? `1.5px solid ${dot.color}` : undefined,
              "--dot": dot.color,
              animation: "transcript-wait 1.2s ease-in-out infinite",
            } as React.CSSProperties
          }
        >
          {/* Tool dots are the theme's foreground colour, so white would vanish on them. */}
          <DotIcon size={10} weight="bold" color={dot.task ? dot.color : dot.color === COLORS.tool ? "var(--theme-bg)" : "white"} />
        </span>
      </span>
    </>
  );
}

// Flies like a plane: banks out wide from a's center and comes in to land on b's center.
// side picks which way it banks, so two dots on one route don't overlap; wide scales how far out it banks.
function flightPath(a: Point, b: Point, side: 1 | -1, wide: number) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy * side;
  const ny = ux * side;
  const bank = Math.max(40, len * 0.35) * wide;
  const c1 = `${a.x + ux * len * 0.25 + nx * bank},${a.y + uy * len * 0.25 + ny * bank}`;
  const c2 = `${b.x - ux * len * 0.25 + nx * bank * 0.6},${b.y - uy * len * 0.25 + ny * bank * 0.6}`;
  return `M${a.x},${a.y} C${c1} ${c2} ${b.x},${b.y}`;
}

const ownerOf = (edge: string) => edge.slice(0, edge.indexOf("->"));

export function TranscriptPanel({ termId }: { termId: string }) {
  const t = useAtomValue(transcriptAtom(termId));
  const claudePid = claudePidOf(useAtomValue(terminalStatusAtom)[termId]);
  return <TranscriptView t={t} empty={!claudePid && t.nodes.length <= 1} emptyText="No claude running in this terminal" />;
}

export function TranscriptView({
  t,
  empty,
  emptyText,
  onSession,
  idle,
  wave = t.turns,
}: {
  t: Transcript;
  empty: boolean;
  emptyText: string;
  onSession?: (termId: string) => void;
  idle?: ReadonlySet<string>;
  wave?: number;
}) {
  const openFile = useSetAtom(openFileAtom);
  const box = useRef<HTMLDivElement>(null);
  const cardEls = useRef(new Map<string, HTMLElement>());
  const [flights, setFlights] = useState<Flight[]>([]);
  // Fixed at first sight so a re-measure mid-flight never changes a plane's speed.
  const flightMs = useRef(new Map<number, number>());
  const dotEls = useRef(new Map<string, HTMLElement>());
  const [dotAt, setDotAt] = useState(new Map<string, Point>());
  // Cards are sized so exactly ROWS lines fill a band's height, then each line shows as many as fit across.
  const [mini, setMini] = useState(true);
  const [grid, setGrid] = useState({ w: 180, wide: 216, h: 90, big: 224, room: 480, across: { agent: 2, tool: 2, file: 2 } });
  const big = mini ? MINI_BIG : grid.big;
  const slot = grid.w + DOTS;
  const squeeze = Math.max(grid.across.agent, 1 + Math.floor(Math.max(0, grid.room - slot) / MIN_STEP));
  const fit = (key: Band) => ROWS * (key === "agent" ? squeeze : grid.across[key]);
  useEffect(() => {
    const root = box.current;
    // Mini keeps the last full-size grid, so a hovered tile grows to the size it has in the bands.
    if (!root || mini) return;
    const rows = [...root.querySelectorAll<HTMLElement>("[data-scroll]")];
    const ro = new ResizeObserver(() => {
      if (!rows.length) return;
      const style = getComputedStyle(rows[0]);
      const gap = parseFloat(style.columnGap) || 0;
      const gapY = parseFloat(style.rowGap) || 0;
      const pad = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const tall = rows[0].clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
      const size = Math.max(48, Math.floor((tall - gapY * (ROWS - 1)) / ROWS));
      const w = Math.round(size * 1.6);
      const wide = Math.round(w * 1.2);
      const across = Object.fromEntries(
        rows.map((row) => [row.dataset.scroll, Math.max(1, Math.floor((row.clientWidth - pad + gap) / ((row.dataset.scroll === "agent" ? w + DOTS : wide) + gap)))]),
      ) as Record<Band, number>;
      setGrid({ w, wide, h: Math.round(size * 0.8), big: size * 2, room: rows[0].clientWidth - pad, across });
    });
    ro.observe(root);
    // The agents band loses width to the root card, so each band counts its own cards across.
    for (const row of rows) ro.observe(row);
    return () => ro.disconnect();
  }, [empty, mini]);

  const done = useMemo(() => new Set(t.done), [t.done]);
  // A finished agent stays in the grid until its finish plane lands on main, then slides into the deck behind main.
  const [parked, setParked] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if ([...parked].some((id) => !done.has(id))) setParked((s) => new Set([...s].filter((id) => done.has(id))));
    const timers = [...done]
      .filter((id) => !parked.has(id))
      .map((id) => {
        const p = t.pulses.find((x) => x.reverse && x.kind === "spawn" && x.edgeId.endsWith(`->${id}`));
        const wait = p ? p.at + p.delay + (flightMs.current.get(p.id) ?? PULSE_MS) - Date.now() : 0;
        return setTimeout(() => setParked((s) => new Set(s).add(id)), Math.max(0, wait));
      });
    return () => timers.forEach(clearTimeout);
  }, [done, parked]);
  // In mini, a file joins the tool whose plane last landed on it.
  const [pulled, setPulled] = useState<ReadonlyMap<string, string>>(new Map());
  const pullSeen = useRef(new Set<number>());
  useEffect(() => {
    const column = new Map(t.nodes.map((n) => [n.id, n.column]));
    const ends = new Map(t.edges.map((e) => [e.id, e]));
    const pull = (e: Transcript["edges"][number]) => column.get(e.from) === "tool" && column.get(e.to) === "file";
    const flying = new Set(t.pulses.map((p) => p.edgeId));
    for (const c of Object.values(t.calls)) for (const f of c.files ?? []) flying.add(f);
    // Replayed history and finished calls never fly to the file, so their files join their tool at once.
    const now = t.edges.filter((e) => pull(e) && !flying.has(e.id) && !pulled.has(e.to));
    if (now.length) setPulled((m) => new Map([...m, ...now.map((e) => [e.to, e.from] as const)]));
    // Timers outlive re-runs on purpose: a pulse is only scheduled once, so clearing it would lose the pull.
    for (const p of t.pulses) {
      const e = ends.get(p.edgeId);
      if (pullSeen.current.has(p.id) || !e || !pull(e)) continue;
      pullSeen.current.add(p.id);
      // A write lands on the file; a read's answer leaves from it.
      const wait = p.at + p.delay + (p.reverse ? 0 : (flightMs.current.get(p.id) ?? PULSE_MS)) - Date.now();
      setTimeout(() => setPulled((m) => new Map(m).set(e.to, e.from)), Math.max(0, wait));
    }
  }, [t.pulses, t.edges, t.nodes, t.calls, pulled]);
  // Tiles that fit in the mini tools area: one column per tool, its newest files down to the bottom.
  const [miniFit, setMiniFit] = useState({ across: 1, down: 1 });
  useEffect(() => {
    const row = mini ? box.current?.querySelector<HTMLElement>('[data-scroll="mini"]') : null;
    if (!row) return;
    const ro = new ResizeObserver(() => {
      const style = getComputedStyle(row);
      const gap = parseFloat(style.columnGap) || 0;
      const wide = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const tall = row.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      const fit = (room: number) => Math.max(1, Math.floor((room + gap) / (tilePx() + gap)));
      setMiniFit({ across: fit(wide), down: fit(tall) });
    });
    ro.observe(row);
    return () => ro.disconnect();
  }, [mini, empty]);
  const shown = useRef({ agent: new Map<string, number>(), tool: new Map<string, number>(), file: new Map<string, number>() });
  const cols = useMemo(() => {
    const sorted = columns(t);
    const out = { ...sorted, agent: sorted.agent.filter((n) => !parked.has(n.id)), finished: sorted.agent.filter((n) => parked.has(n.id)) };
    for (const key of ["agent", "tool", "file"] as const) {
      out[key] = settle(shown.current[key], out[key], t.touched, fit(key));
      shown.current[key] = new Map(out[key].map((n) => [n.id, t.touched[n.id]]));
    }
    return out;
  }, [t, grid, parked]);
  // Re-renders every 15s so "2m ago" keeps counting while nothing new arrives.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const active = useMemo(() => {
    const out = busy(t);
    for (const id of idle ?? []) out.delete(id);
    return out;
  }, [t, idle]);
  const pulsing = useMemo(() => new Set(t.pulses.map((p) => p.edgeId)), [t.pulses]);
  // Each card animates with the newest plane that lands on it: the target going out, the source coming back.
  const dotList = useRef<Dot[]>([]);
  // An expired call can still be pending, so it's remembered or the next pass would give it a fresh dot.
  const expired = useRef(new Set<string>());
  const spawned = useRef(new Set<number>());
  const flown = useRef(new Set<number>());
  const [dropped, setDropped] = useState(0);
  const [fanned, setFanned] = useState(false);
  const [prompted, setPrompted] = useState(0);
  const promptSeen = useRef(0);
  const dots = useMemo(() => {
    const agents = new Set(t.nodes.filter((n) => n.column === "agent").map((n) => n.id));
    // Main and every running agent keep dots; a finished agent's leftover dots pop.
    const owns = (edge: string) => {
      const o = ownerOf(edge);
      return o === "main" || (agents.has(o) && !done.has(o));
    };
    const pending = new Map(Object.entries(t.calls).filter(([, c]) => owns(c.edge)));
    const seen = t.touched.main;
    const fresh = prompted !== promptSeen.current;
    promptSeen.current = prompted;
    // Two dots on one edge each take their own plane back, oldest first.
    const take = (edge: string, after = -1) => {
      const p = t.pulses.find((x) => x.edgeId === edge && x.reverse && x.id > after && !flown.current.has(x.id));
      if (p) flown.current.add(p.id);
      return p;
    };
    const next = dotList.current.map((d) => {
      if (d.gone || d.agent) return d;
      if (d.task) {
        const task = t.tasks[d.id.slice("task:".length)];
        return !task || task.done || !owns(d.edge) ? { ...d, gone: true } : { ...d, task };
      }
      if (d.prompt) return fresh || d.seen !== seen ? { ...d, gone: true } : d;
      if (!owns(d.edge)) return { ...d, gone: true };
      if (d.message) {
        const back = take(d.edge, d.out);
        return back ? { ...d, gone: true, back } : d;
      }
      return pending.has(d.id) ? d : { ...d, gone: true, back: take(d.edge, d.out) };
    });
    for (const [id, c] of pending) {
      if (expired.current.has(id) || next.some((d) => d.id === id)) continue;
      const out = [...t.pulses].reverse().find((p) => p.edgeId === c.edge && !p.reverse && !flown.current.has(p.id));
      if (out) flown.current.add(out.id);
      next.push({ id, owner: ownerOf(c.edge), edge: c.edge, color: COLORS[c.kind], out: out?.id });
    }
    for (const [id, task] of Object.entries(t.tasks)) {
      const edge = `${task.owner}->task`;
      if (task.done || !owns(edge) || next.some((d) => d.id === `task:${id}`)) continue;
      next.push({ id: `task:${id}`, owner: task.owner, edge, color: COLORS.spawn, task });
    }
    for (const p of t.pulses) {
      if (p.kind !== "spawn" || p.reverse || !owns(p.edgeId) || spawned.current.has(p.id)) continue;
      spawned.current.add(p.id);
      const owner = ownerOf(p.edgeId);
      next.push({ id: `spawn:${p.id}`, owner, edge: p.edgeId, color: p.color, out: p.id, agent: p.edgeId.slice(owner.length + 2) });
    }
    // ponytail: a message to an agent that never answers keeps its dot until the panel remounts.
    for (const p of t.pulses) {
      if (p.kind === "spawn" || p.reverse || !owns(p.edgeId) || flown.current.has(p.id)) continue;
      flown.current.add(p.id);
      const back = take(p.edgeId, p.id);
      next.push({ id: `message:${p.id}`, owner: ownerOf(p.edgeId), edge: p.edgeId, color: p.color, out: p.id, message: true, gone: !!back, back });
    }
    if (fresh) next.push({ id: `prompt:${prompted}:${Date.now()}`, owner: "main", edge: "", color: "var(--theme-accent)", prompt: true, seen });
    // A plane back that no dot sent out (an agent's reply or finish) gets a dot of its own to land on.
    for (const p of t.pulses) {
      if (!p.reverse || !owns(p.edgeId) || flown.current.has(p.id)) continue;
      flown.current.add(p.id);
      next.push({ id: `back:${p.id}`, owner: ownerOf(p.edgeId), edge: p.edgeId, color: p.color, gone: true, back: p });
    }
    dotList.current = next;
    return next;
  }, [t.calls, t.tasks, t.pulses, t.nodes, t.touched, done, dropped, prompted]);
  const [sunk, setSunk] = useState<Record<string, number>>({});
  const roots = useRef(new Set<string>());
  roots.current = new Set(t.nodes.filter((n) => n.column === "root").map((n) => n.id));
  const waveSeen = useRef(wave);
  useEffect(() => {
    const fresh = wave > waveSeen.current;
    waveSeen.current = wave;
    const root = box.current;
    if (!fresh || !root) return;
    const origin = root.getBoundingClientRect();
    // Only cards on screen take a slot, or the deck behind main and scrolled-off cards stall the wave's start.
    const order = [...cardEls.current]
      .filter(([id]) => !roots.current.has(id))
      .flatMap(([id, el]) => {
        const r = el.getBoundingClientRect();
        const clip = el.closest("[data-scroll]")?.getBoundingClientRect();
        if (!clip || r.bottom <= clip.top || r.top >= clip.bottom) return [];
        return [{ id, at: r.left - origin.left + r.top - origin.top }];
      })
      .sort((a, b) => a.at - b.at);
    const step = Math.min(10, 200 / Math.max(1, order.length));
    // Wave 2 chases wave 1 halfway through, but every card stays under long enough to read as dipped.
    const back = 50 + Math.max(100, (order.length * step) / 2);
    const timers = order.flatMap(({ id }, i) => [
      setTimeout(() => setSunk((d) => ({ ...d, [id]: 0.35 + Math.random() * 0.35 })), 50 + i * step),
      setTimeout(() => setSunk(({ [id]: _, ...d }) => d), back + i * step),
    ]);
    return () => {
      timers.forEach(clearTimeout);
      // A wave cut short by the next one would otherwise leave its cards under.
      setSunk({});
    };
  }, [wave]);
  // A sent prompt bumps main's card down, and a dot pops out as it springs back.
  const turnsSeen = useRef(t.turns);
  useEffect(() => {
    const fresh = t.turns > turnsSeen.current;
    turnsSeen.current = t.turns;
    const el = cardEls.current.get("main");
    if (!fresh || !el) return;
    el.animate(
      [{ transform: "none" }, { transform: "translateY(5px) scale(0.98)", offset: 0.35 }, { transform: "none" }],
      { duration: 450, easing: "cubic-bezier(.3,.7,.3,1)", composite: "add" },
    );
    const timer = setTimeout(() => setPrompted(t.turns), 300);
    return () => clearTimeout(timer);
  }, [t.turns]);
  const dropDot = useCallback((id: string) => {
    dotList.current = dotList.current.filter((d) => d.id !== id);
    setDropped((n) => n + 1);
  }, []);
  const expire = useCallback((id: string) => {
    expired.current.add(id);
    dotList.current = dotList.current.map((d) => (d.id === id ? { ...d, gone: true } : d));
    setDropped((n) => n + 1);
  }, []);
  // The dots cluster by a tiny force sim: a spring to a point under main or right of an agent, pushing each other apart.
  const sim = useRef(new Map<string, { owner: string; x: number; y: number; vx: number; vy: number }>());
  const size = (owner: string) => (owner === "main" ? { w: big, h: big / 2 } : mini ? { w: tilePx(), h: tilePx() } : { w: grid.w, h: grid.h });
  const placers = useRef(new Map<string, (p: Point) => void>());
  const place = useCallback((id: string, fn: ((p: Point) => void) | null) => {
    if (fn) placers.current.set(id, fn);
    else placers.current.delete(id);
  }, []);
  // A new dot drops out of main's bottom edge or an agent's right edge, and the cluster makes room for it.
  const body = (id: string, owner: string) => {
    let b = sim.current.get(id);
    if (!b) {
      const { w, h } = size(owner);
      const jitter = (Math.random() - 0.5) * 8;
      const out = 4 + Math.random() * 2;
      const drift = (Math.random() - 0.5) * 4;
      b =
        owner === "main" || mini
          ? { owner, x: w / 2 + jitter, y: h + 2, vx: drift, vy: out }
          : { owner, x: w + 2, y: h / 2 + jitter, vx: out, vy: drift };
      sim.current.set(id, b);
    }
    return b;
  };
  const cardEl = useCallback((id: string) => cardEls.current.get(id), []);
  // A popping dot shoves its neighbours out; the spring brings them back.
  const wake = useRef(() => {});
  const blast = useCallback((id: string) => {
    const at = sim.current.get(id);
    if (!at) return;
    for (const [other, b] of sim.current) {
      if (other === id || b.owner !== at.owner) continue;
      const dx = b.x - at.x;
      const dy = b.y - at.y;
      const d = Math.hypot(dx, dy) || 0.01;
      const push = 7 * Math.max(0, 1 - d / 70);
      b.vx += (dx / d) * push;
      b.vy += (dy / d) * push;
    }
    wake.current();
  }, []);
  const dotFor = (p: Pulse) => dots.find((d) => (p.reverse ? d.back?.id === p.id : d.out === p.id));

  const hits = useMemo(() => {
    const ends = new Map(t.edges.map((e) => [e.id, e]));
    const out = new Map<string, Pulse>();
    for (const p of t.pulses) {
      const e = ends.get(p.edgeId);
      // A plane returning to one of main's dots lands there, not on the card; a spawn's dot becomes the card instead.
      if (p.reverse ? dotFor(p) : spawned.current.has(p.id)) continue;
      if (e) out.set(p.reverse ? e.from : e.to, p);
    }
    return out;
  }, [t.edges, t.pulses, dots]);

  // Lines are drawn over the columns from the cards' live positions, so they follow scrolling.
  const measure = useCallback(() => {
    const root = box.current;
    if (!root) return;
    const origin = root.getBoundingClientRect();
    // A card's center, held inside its row's visible area so a scrolled-off card is reached at the edge.
    const center = (id: string) => {
      const el = cardEls.current.get(id);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const clip = el.closest("[data-scroll]")?.getBoundingClientRect();
      const midX = r.left + r.width / 2;
      const midY = r.top + r.height / 2;
      const x = clip ? Math.min(Math.max(midX, clip.left + 2), clip.right - 2) : midX;
      const y = clip ? Math.min(Math.max(midY, clip.top + 2), clip.bottom - 2) : midY;
      return { x: x - origin.left, y: y - origin.top };
    };
    const next: Flight[] = [];
    for (const e of t.edges) {
      if (!pulsing.has(e.id)) continue;
      const a = center(e.from);
      const b = center(e.to);
      if (a && b) next.push({ id: e.id, a, b });
    }
    // Every plane flies at one speed: crossing the whole panel takes PULSE_MS, so no leg outlasts what the store schedules.
    const ms = new Map<number, number>();
    for (const p of t.pulses) {
      const f = next.find((x) => x.id === p.edgeId);
      const known = flightMs.current.get(p.id);
      if (known) ms.set(p.id, known);
      else if (f && root.clientWidth)
        ms.set(p.id, PULSE_MS * Math.min(1, Math.max(0.25, Math.hypot(f.b.x - f.a.x, f.b.y - f.a.y) / root.clientWidth)));
    }
    flightMs.current = ms;
    setFlights(next);
    const at = new Map<string, Point>();
    for (const [id, el] of dotEls.current) {
      const r = el.getBoundingClientRect();
      at.set(id, { x: r.left + r.width / 2 - origin.left, y: r.top + r.height / 2 - origin.top });
    }
    setDotAt(at);
  }, [t.nodes, t.edges, t.pulses, pulsing, dots]);

  useLayoutEffect(measure, [measure, cols]);

  useEffect(() => {
    const live = new Set(dots.map((d) => d.id));
    for (const id of sim.current.keys()) if (!live.has(id)) sim.current.delete(id);
    const GAP = 22;
    let frame = 0;
    const step = () => {
      const bodies = [...sim.current.values()];
      for (const b of bodies) {
        const { w, h } = size(b.owner);
        const main = b.owner === "main" || mini;
        b.vx += ((main ? w / 2 : w + 22) - b.x) * 0.02;
        b.vy += ((main ? h + 34 : h / 2) - b.y) * 0.02;
      }
      for (let i = 0; i < bodies.length; i++)
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i];
          const b = bodies[j];
          if (a.owner !== b.owner) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 0.01;
          if (d >= GAP) continue;
          const push = ((GAP - d) * 0.15) / d;
          a.vx -= dx * push;
          a.vy -= dy * push;
          b.vx += dx * push;
          b.vy += dy * push;
        }
      let moving = false;
      for (const [id, b] of sim.current) {
        b.vx *= 0.82;
        b.vy *= 0.82;
        b.x += b.vx;
        b.y += b.vy;
        placers.current.get(id)?.(b);
        if (Math.abs(b.vx) + Math.abs(b.vy) > 0.03) moving = true;
      }
      // Planes leave from and land on the dots, so they follow the cluster while it settles.
      measure();
      if (moving) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    wake.current = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(step);
    };
    return () => cancelAnimationFrame(frame);
  }, [dots, grid, mini, measure]);

  // When a column reorders, each card slides from where it was to where it is now; flights are re-measured
  // every frame while that runs, so dots in the air still land on their card.
  // Offsets ignore transforms, so a card mid-slide is measured where it's headed, not where it is.
  const spots = useRef(new Map<string, { x: number; y: number; band?: string }>());
  useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const scrolled = (band?: string) => (band && root.querySelector<HTMLElement>(`[data-scroll="${band}"]`)?.scrollTop) || 0;
    const next = new Map<string, { x: number; y: number; band?: string }>();
    let moved = false;
    for (const [id, el] of cardEls.current) {
      let x = 0;
      let y = 0;
      for (let n: HTMLElement | null = el; n && n !== root; n = n.offsetParent as HTMLElement | null) {
        x += n.offsetLeft;
        y += n.offsetTop;
      }
      const band = el.closest<HTMLElement>("[data-scroll]")?.dataset.scroll;
      next.set(id, { x, y, band });
      const before = spots.current.get(id);
      if (!before) continue;
      const dx = before.x - x;
      const dy = before.y - scrolled(before.band) - (y - scrolled(band));
      if (!dx && !dy) continue;
      moved = true;
      const from = `translate(${dx}px, ${dy}px)`;
      const up = dy > 0 || (dy === 0 && dx > 0);
      el.style.position = "relative";
      el.style.zIndex = up ? "2" : "1";
      el.animate(
        up
          ? [
              { transform: from },
              { transform: "translate(0, 0) scale(1.04)", offset: 0.7 },
              { transform: "none" },
            ]
          : [{ transform: from }, { transform: "none" }],
        {
          duration: up ? 450 : 350,
          easing: "cubic-bezier(.2,.8,.2,1)",
          composite: "add",
        },
      ).onfinish = () => {
        el.style.zIndex = "";
      };
    }
    spots.current = next;
    if (!moved) return;
    let frame = 0;
    const end = performance.now() + 500;
    const follow = () => {
      measure();
      if (performance.now() < end) frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [cols, measure, pulled]);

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
  const knockOf = (id: string) => {
    const p = hits.get(id);
    const f = p && flights.find((x) => x.id === p.edgeId);
    if (!f) return undefined;
    const dx = (f.b.x - f.a.x) * (p.reverse ? -1 : 1);
    const dy = (f.b.y - f.a.y) * (p.reverse ? -1 : 1);
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  };
  const card = (c: CardNode) => (
    <Card
      key={c.id}
      card={c}
      done={done.has(c.id)}
      active={active.has(c.id)}
      hit={flightMs.current.has(hits.get(c.id)?.id ?? -1) ? hits.get(c.id) : undefined}
      knock={knockOf(c.id)}
      ms={flightMs.current.get(hits.get(c.id)?.id ?? -1)}
      when={ago(t.seenAt[c.id], now)}
      enter={!spots.current.has(c.id)}
      sink={sunk[c.id]}
      mini={mini && c.column !== "root" && !parked.has(c.id)}
      onRef={ref(c.id)}
      onOpen={
        c.file
          ? () => void openFile(c.file!)
          : c.kind === "claude" && onSession
            ? () => onSession(c.id.slice(0, -"/main".length))
            : undefined
      }
    />
  );

  const nodeById = new Map(t.nodes.map((n) => [n.id, n]));
  // A dot wears the icon of the card it's waiting on: Bash's terminal, a file's type, the agent it's spawning.
  const dotIcon = (d: Dot) => {
    if (d.prompt) return User;
    if (d.task) return d.task.kind === "monitor" ? Eye : Terminal;
    const to = nodeById.get(d.edge.slice(d.owner.length + 2));
    return to ? cardIcon(to) : Wrench;
  };
  const dotsOf = (owner: string) => {
    const { w, h } = size(owner);
    return dots
      .filter((d) => d.owner === owner)
      .map((d) => (
        <CallDot
          key={d.id}
          dot={d}
          start={body(d.id, owner)}
          from={{ x: w / 2, y: h / 2 }}
          ms={d.back ? flightMs.current.get(d.back.id) : undefined}
          onRef={(el) => (el ? dotEls.current.set(d.id, el) : dotEls.current.delete(d.id))}
          onPlace={place}
          onGone={dropDot}
          onPop={blast}
          onExpire={expire}
          icon={dotIcon(d)}
          target={cardEl}
          stage={box.current}
        />
      ));
  };
  const agentCard = (c: CardNode) => (
    <div key={c.id} className="relative [&>:first-child]:w-full [&>:first-child]:h-full isolate [&>svg]:-z-10">
      {card(c)}
      {dotsOf(c.id)}
    </div>
  );
  const fanAcross = Math.max(1, Math.floor((grid.across.agent * (grid.w + 8)) / (big + 8)));
  const fanRows = Math.ceil(cols.finished.length / fanAcross);

  const rootColumn = (
    <div className="relative" onMouseEnter={() => setFanned(true)} onMouseLeave={() => setFanned(false)}>
      {/* Sized to the whole fan while open, so the gaps between fanned cards don't close it. */}
      <div
        className={`absolute left-0 top-0 [&_.transcript-card>*]:transition-opacity ${fanned ? "z-20" : "z-0 [&_.transcript-card>*]:opacity-0"}`}
        style={fanned ? { width: (big + 8) * (fanAcross + 1), height: (big / 2 + 8) * fanRows } : undefined}
      >
        {cols.finished.map((c, i) => (
          <div
            key={c.id}
            className="absolute left-0 top-0 [&>*]:w-full [&>*]:h-full"
            style={{
              width: big,
              height: big / 2,
              zIndex: cols.finished.length - i,
              transition: "transform 300ms cubic-bezier(.2,.8,.2,1), opacity 300ms",
              opacity: fanned || i < 2 ? 1 : 0,
              transform: fanned
                ? `translate(${(big + 8) * (1 + (i % fanAcross))}px, ${(big / 2 + 8) * Math.floor(i / fanAcross)}px)`
                : `translate(${Math.min(i + 1, 2) * 4}px, ${Math.min(i + 1, 2) * 4}px)`,
            }}
          >
            {card(c)}
          </div>
        ))}
      </div>
      <div className="relative z-[1] [&>*]:w-(--big) [&>*]:h-[calc(var(--big)/2)]" style={{ "--big": `${big}px` } as React.CSSProperties}>
        {card(cols.root)}
      </div>
      {dotsOf("main")}
    </div>
  );
  const band = (color: string) => ({
    borderRadius: 12,
    background: `linear-gradient(180deg, color-mix(in srgb, ${color} 7%, var(--tx-canvas)), color-mix(in srgb, ${color} 3%, var(--tx-canvas)))`,
    border: `1px solid color-mix(in srgb, ${color} 18%, transparent)`,
  });
  const miniTile = (c: CardNode) => {
    const agent = c.column === "agent";
    return (
      <div
        key={c.id}
        className="group relative shrink-0 hover:z-30"
        style={{ "--card-w": `${agent ? grid.w : grid.wide}px`, "--card-h": `${grid.h}px` } as React.CSSProperties}
      >
        <div className="relative isolate w-12 h-12 [&>svg]:-z-10">
          {card(c)}
          {agent && dotsOf(c.id)}
        </div>
      </div>
    );
  };

  const filesOf = (tool: string) =>
    cols.file
      .filter((f) => pulled.get(f.id) === tool)
      .sort((a, b) => (t.touched[b.id] ?? 0) - (t.touched[a.id] ?? 0))
      .slice(0, miniFit.down - 1);

  if (empty)
    return (
      <div className="h-full flex items-center justify-center text-xs" style={{ color: "var(--theme-fg-muted)" }}>
        {emptyText}
      </div>
    );

  return (
    <div ref={box} className="h-full relative flex flex-col gap-3 p-2" style={{ ...TOKENS, background: "var(--tx-canvas)" }}>
      <style>{STYLES}</style>
      <button
        onClick={() => setMini((m) => !m)}
        title={mini ? "Expand" : "Minimize"}
        className="absolute bottom-4 right-4 z-40 p-1.5 rounded-md cursor-pointer"
        style={{ color: "var(--tx-text-2)", border: "1px solid var(--tx-line)", background: "var(--tx-card)" }}
      >
        {mini ? <ArrowsOutSimple size={14} /> : <ArrowsInSimple size={14} />}
      </button>
      {!mini && t.chips.length > 0 && (
        <div className="flex gap-2 pt-2 pl-2 shrink-0">
          {t.chips.map((c) => (
            <ChipSquare key={c.kind} chip={c} />
          ))}
        </div>
      )}
      {mini ? (
        <div className="relative flex-1 flex flex-col min-h-0 min-w-0" style={band("var(--tx-agent)")}>
          {/* MINI_GAP leaves room for main's dots, which hang below its card. */}
          <div className="flex flex-col px-5 pt-5 items-center shrink-0" style={{ gap: MINI_GAP, paddingBottom: MINI_GAP }}>
            {rootColumn}
            {cols.agent.length > 0 && (
              <div data-scroll="mini-agent" className="relative z-[2] self-stretch flex flex-wrap justify-center content-start gap-x-1.5" style={{ rowGap: MINI_GAP }}>
                {cols.agent.map(miniTile)}
              </div>
            )}
          </div>
          <div data-scroll="mini" className="flex-1 min-w-0 min-h-0 flex flex-row justify-center items-start gap-1.5 mx-5 mb-2 p-3">
            {cols.tool.slice(0, miniFit.across).map((tool) => (
              <div key={tool.id} className="flex flex-col gap-1.5 shrink-0">
                {[tool, ...filesOf(tool.id)].map(miniTile)}
              </div>
            ))}
          </div>
        </div>
      ) : (
      <div className="flex flex-col gap-3 flex-1 min-h-0">
        {COLUMNS.map(({ key, label, color }) => {
          const list = cols[key];
          return (
            <div
              key={key}
              className="relative flex-1 flex flex-row min-h-0 min-w-0"
              style={band(color)}
            >
              {list.length > fit(key) && (
                <span
                  className="absolute top-3 right-3 z-10 text-[11px] font-semibold px-2.5 py-1 rounded-full"
                  style={{ color: "var(--tx-text-2)", border: "1px solid var(--tx-line)", background: "var(--tx-card)" }}
                >
                  +{list.length - fit(key)}
                </span>
              )}
              <div
                title={label}
                className={key === "agent" ? "flex flex-col pl-8 pr-3 shrink-0 items-start justify-start py-5" : "hidden"}
              >
                {key === "agent" ? rootColumn : null}
              </div>
              <div
                data-scroll={key}
                // Agents stack down and wrap into a new column, each with room on its right for its dots.
                className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex px-5 pt-5 pb-5 gap-2 ${key === "agent" ? "flex-row [&>*>*>*]:w-(--card-w) [&>*>*>*]:h-(--card-h)" : "flex-col [&>*>*]:w-(--card-w) [&>*>*]:h-(--card-h)"}`}
                // "safe" falls back to the top once a row overflows, so its first cards stay reachable.
                style={{ justifyContent: key === "agent" ? "flex-start" : "safe center", "--card-w": `${key === "agent" ? grid.w : grid.wide}px`, "--card-h": `${grid.h}px` } as React.CSSProperties}
              >
                {key === "agent"
                  ? Array.from({ length: Math.ceil(list.length / ROWS) }, (_, col) => {
                      const n = Math.ceil(list.length / ROWS);
                      // Past what fits side by side, every extra column tucks further under the one before it.
                      const step = n > grid.across.agent ? Math.max(MIN_STEP, (grid.room - slot) / (n - 1)) : slot + 8;
                      return (
                        <div key={col} className="relative flex flex-col gap-2 shrink-0 z-(--z) hover:z-50" style={{ marginLeft: col ? step - slot - 8 : 0, "--z": n - col } as React.CSSProperties}>
                          {list.slice(col * ROWS, col * ROWS + ROWS).map((c) => (
                            <div key={c.id} style={{ paddingRight: DOTS }}>
                              {agentCard(c)}
                            </div>
                          ))}
                        </div>
                      );
                    })
                  : diamondRows(list.length, grid.across[key], ROWS).map((n, i, rows) => {
                      const start = rows.slice(0, i).reduce((a, b) => a + b, 0);
                      return (
                        <div key={i} className="flex flex-row justify-center gap-2">
                          {list.slice(start, start + n).map(card)}
                        </div>
                      );
                    })}
              </div>
            </div>
          );
        })}
      </div>
      )}
      <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible">
        {flights.flatMap((f) =>
          t.pulses
            .filter((p) => p.edgeId === f.id && !spawned.current.has(p.id))
            .map((p) => {
              // Seeded from the pulse id, not Math.random(), so re-measuring mid-flight keeps the same arc.
              const dot = dotFor(p);
              const a = (dot && dotAt.get(dot.id)) ?? f.a;
              const path = flightPath(a, f.b, p.id % 2 ? 1 : -1, 0.5 + ((p.id * 0.618) % 1));
              return (
                <g key={p.id}>
                  <Trail path={path} pulse={p} />
                  <FlightSparks path={path} pulse={p} ms={flightMs.current.get(p.id) ?? PULSE_MS} />
                  <PulseDot path={path} pulse={p} ms={flightMs.current.get(p.id) ?? PULSE_MS} />
                  <Sparks at={p.reverse ? a : f.b} pulse={p} ms={flightMs.current.get(p.id) ?? PULSE_MS} />
                </g>
              );
            }),
        )}
      </svg>
    </div>
  );
}
