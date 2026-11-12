import React, { useEffect, useLayoutEffect, useRef, useState } from "react";

const R = 3;
const DOT = 3;
const GAP = DOT / 4;

type Dot = readonly [string, string, number, number];

const SPACE = 2.5;
const px = (n: number) => `${(n - DOT / 2).toFixed(2)}px`;

function sizedRing(w: number, h: number, r: number): Dot[] {
  const dots: Dot[] = [];
  const arc = Math.max(1, Math.round(((Math.PI / 2) * (r + GAP)) / SPACE));
  const corners = [[r, r, -1, -1], [w - r, r, 1, -1], [w - r, h - r, 1, 1], [r, h - r, -1, 1]] as const;
  for (const [cx, cy, sx, sy] of corners)
    for (let k = 0; k <= arc; k++) {
      const a = ((k / arc) * Math.PI) / 2;
      dots.push([px(cx + sx * (r + GAP) * Math.cos(a)), px(cy + sy * (r + GAP) * Math.sin(a)), sx * Math.cos(a), sy * Math.sin(a)]);
    }
  const edge = (len: number, at: (t: number) => Dot) => {
    const n = Math.max(1, Math.round(len / SPACE));
    for (let k = 1; k < n; k++) dots.push(at(k / n));
  };
  edge(w - 2 * r, (t) => [px(r + t * (w - 2 * r)), px(-GAP), 0, -1]);
  edge(w - 2 * r, (t) => [px(r + t * (w - 2 * r)), px(h + GAP), 0, 1]);
  edge(h - 2 * r, (t) => [px(-GAP), px(r + t * (h - 2 * r)), -1, 0]);
  edge(h - 2 * r, (t) => [px(w + GAP), px(r + t * (h - 2 * r)), 1, 0]);
  return dots;
}

const randomTiming = () => ({
  animationDelay: `${-Math.random() * 2.4}s`,
  animationDuration: `${1.2 + Math.random() * 1.2}s`,
  exitDelay: Math.random() * 60,
  exitDuration: 500 + Math.random() * 300,
  burst: 6 + Math.random() * 6,
});

export const WAITING_CYAN = "#39c5cf";

const EXIT_MS = 900;

type Firework = { id: number; left: string; top: string; sparks: React.CSSProperties[] };

const SPARKS = 8;
let nextId = 0;

const firework = ([left, top]: Dot): Firework => ({
  id: nextId++,
  left,
  top,
  sparks: Array.from({ length: SPARKS }, (_, k) => {
    const a = ((k + Math.random() * 0.5) / SPARKS) * Math.PI * 2;
    const burst = 6 + Math.random() * 6;
    return {
      "--dx": `${(Math.cos(a) * burst).toFixed(2)}px`,
      "--dy": `${(Math.sin(a) * burst).toFixed(2)}px`,
      animation: `pulseDotOut ${500 + Math.random() * 300}ms cubic-bezier(.15,.7,.3,1) both`,
    } as React.CSSProperties;
  }),
});

// A line can run hundreds of dots; each gets a random phase layer, and only the layers animate.
const PHASES = 12;

/** The chip ring's dots laid in a straight row: same size, spacing and color, twinkling via PHASES animated layers. */
export const PulseLine: React.FC<{ width: number; paused?: boolean }> = ({ width, paused }) => {
  const [timing] = useState(() => Array.from({ length: PHASES }, () => randomTiming()));
  const phase = useRef<number[]>([]);
  const n = Math.max(1, Math.round(width / SPACE));
  const layers: number[][] = Array.from({ length: PHASES }, () => []);
  for (let i = 0; i <= n; i++) layers[(phase.current[i] ??= Math.floor(Math.random() * PHASES))].push(i);
  const top = `calc(50% - ${DOT / 2}px)`;
  return (
    <>
      {layers.map((dots, p) => (
        <div
          key={p}
          aria-hidden
          className="pulse-dot-phase"
          style={{ animationDelay: timing[p].animationDelay, animationDuration: timing[p].animationDuration, animationPlayState: paused ? "paused" : "running" }}
        >
          {dots.map((i) => (
            <span key={i} className="pulse-dot" style={{ left: px((i * width) / n), top }} />
          ))}
        </div>
      ))}
    </>
  );
};

export const PulseDots: React.FC<{ on: boolean; waiting?: boolean; radius?: number }> = ({ on, waiting, radius = R }) => {
  const timing = useRef<ReturnType<typeof randomTiming>[]>([]);
  const marker = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const parent = marker.current?.parentElement;
    if (!parent) return;
    const measure = () => setSize({ w: parent.offsetWidth, h: parent.offsetHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(parent);
    return () => ro.disconnect();
  }, [radius]);
  const [exiting, setExiting] = useState(false);
  const [wasOn, setWasOn] = useState(on);
  const [wasWaiting, setWasWaiting] = useState(!!waiting);
  if (on !== wasOn) {
    setWasOn(on);
    setExiting(!on);
  }
  if (on && !!waiting !== wasWaiting) setWasWaiting(!!waiting);
  useEffect(() => {
    if (!exiting) return;
    const id = setTimeout(() => setExiting(false), EXIT_MS);
    return () => clearTimeout(id);
  }, [exiting]);
  const [fireworks, setFireworks] = useState<Firework[]>([]);
  useEffect(() => {
    if (!on || !waiting || !size) return setFireworks([]);
    const dots = sizedRing(size.w, size.h, radius);
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (fn: () => void, ms: number) => {
      const id = setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
    };
    const fire = () => {
      const fw = firework(dots[Math.floor(Math.random() * dots.length)]);
      setFireworks((f) => [...f, fw]);
      later(() => setFireworks((f) => f.filter((x) => x !== fw)), EXIT_MS);
      later(fire, 800 + Math.random() * 1400);
    };
    later(fire, Math.random() * 800);
    return () => timers.forEach(clearTimeout);
  }, [on, waiting, size, radius]);

  const sizer = <span ref={marker} hidden />;
  if (!on && !exiting) return sizer;
  const ring: readonly Dot[] = size ? sizedRing(size.w, size.h, radius) : [];
  return (
    <>
      {sizer}
      {ring.map(([left, top, dx, dy], i) => {
        const t = (timing.current[i] ??= randomTiming());
        const style: React.CSSProperties = exiting
          ? ({
              left,
              top,
              "--dx": `${(dx * t.burst).toFixed(2)}px`,
              "--dy": `${(dy * t.burst).toFixed(2)}px`,
              animation: `pulseDotOut ${t.exitDuration}ms cubic-bezier(.15,.7,.3,1) ${t.exitDelay}ms both`,
              background: wasWaiting ? WAITING_CYAN : undefined,
            } as React.CSSProperties)
          : { left, top, animationDelay: t.animationDelay, animationDuration: t.animationDuration, background: waiting ? WAITING_CYAN : undefined };
        return <span key={i} aria-hidden className="pulse-dot" style={style} />;
      })}
      {fireworks.map((fw) =>
        fw.sparks.map((s, k) => (
          <span key={`${fw.id}-${k}`} aria-hidden className="pulse-dot" style={{ ...s, left: fw.left, top: fw.top, background: WAITING_CYAN }} />
        )),
      )}
    </>
  );
};
