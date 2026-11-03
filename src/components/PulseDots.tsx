import React, { useEffect, useState } from "react";

// Concentric with the badge's rounded-[3px]: ring sits GAP px out, so its corner radius is 3 + GAP.
const R = 3;
const DOT = 3;
const GAP = DOT / 2;
const pos = (base: string, offset: number) => `calc(${base} + ${(offset - DOT / 2).toFixed(2)}px)`;
const CORNERS = [
  { x: `${R}px`, y: `${R}px`, sx: -1, sy: -1 },
  { x: `100% - ${R}px`, y: `${R}px`, sx: 1, sy: -1 },
  { x: `100% - ${R}px`, y: `100% - ${R}px`, sx: 1, sy: 1 },
  { x: `${R}px`, y: `100% - ${R}px`, sx: -1, sy: 1 },
];
const RING = [
  ...CORNERS.flatMap(({ x, y, sx, sy }) =>
    [0, 30, 60, 90].map((deg) => {
      const a = (deg * Math.PI) / 180;
      return [pos(x, sx * (R + GAP) * Math.cos(a)), pos(y, sy * (R + GAP) * Math.sin(a)), sx * Math.cos(a), sy * Math.sin(a)] as const;
    }),
  ),
  [pos("50%", 0), pos("0px", -GAP), 0, -1] as const,
  [pos("50%", 0), pos("100%", GAP), 0, 1] as const,
  [pos("0px", -GAP), pos("50%", 0), -1, 0] as const,
  [pos("100%", GAP), pos("50%", 0), 1, 0] as const,
];

export const WAITING_ORANGE = "#f0883e";

const EXIT_MS = 900;

export const PulseDots: React.FC<{ on: boolean; waiting?: boolean }> = ({ on, waiting }) => {
  const [timing] = useState(() =>
    RING.map(() => ({
      animationDelay: `${-Math.random() * 2.4}s`,
      animationDuration: `${1.2 + Math.random() * 1.2}s`,
      exitDelay: Math.random() * 60,
      exitDuration: 500 + Math.random() * 300,
      burst: 6 + Math.random() * 6,
    })),
  );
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

  if (!on && !exiting) return null;
  return (
    <>
      {RING.map(([left, top, dx, dy], i) => {
        const t = timing[i];
        const style: React.CSSProperties = exiting
          ? ({
              left,
              top,
              "--dx": `${(dx * t.burst).toFixed(2)}px`,
              "--dy": `${(dy * t.burst).toFixed(2)}px`,
              animation: `pulseDotOut ${t.exitDuration}ms cubic-bezier(.15,.7,.3,1) ${t.exitDelay}ms both`,
              background: wasWaiting ? WAITING_ORANGE : undefined,
            } as React.CSSProperties)
          : waiting
            ? { left, top, animation: "none", opacity: 1, background: WAITING_ORANGE }
            : { left, top, animationDelay: t.animationDelay, animationDuration: t.animationDuration };
        return <span key={i} aria-hidden className="pulse-dot" style={style} />;
      })}
    </>
  );
};
