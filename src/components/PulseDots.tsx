import React, { useEffect, useState } from "react";

const DOT = 2;
const N = 4;
const CORNERS = [0, N - 1, N * (N - 1), N * N - 1];
const GRID = Array.from({ length: N * N }, (_, i) => i)
  .filter((i) => !CORNERS.includes(i))
  .map((i) => {
    const fx = ((i % N) + 0.5) / N;
    const fy = (Math.floor(i / N) + 0.5) / N;
    const len = Math.hypot(fx - 0.5, fy - 0.5);
    return [`calc(${fx * 100}% - ${DOT / 2}px)`, `calc(${fy * 100}% - ${DOT / 2}px)`, (fx - 0.5) / len, (fy - 0.5) / len] as const;
  });

export const WAITING_ORANGE = "#f0883e";

const EXIT_MS = 900;

export const PulseDots: React.FC<{ on: boolean; waiting?: boolean }> = ({ on, waiting }) => {
  const [timing] = useState(() =>
    GRID.map(() => ({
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
      {GRID.map(([left, top, dx, dy], i) => {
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
          : { left, top, animationDelay: t.animationDelay, animationDuration: t.animationDuration, background: waiting ? WAITING_ORANGE : undefined };
        return <span key={i} aria-hidden className={exiting ? "pulse-dot pulse-dot-out" : "pulse-dot"} style={style} />;
      })}
    </>
  );
};
