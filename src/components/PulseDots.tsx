import React, { useState } from "react";

// Concentric with the badge's rounded-[3px]: ring sits GAP px out, so its corner radius is 3 + GAP.
const R = 3;
const GAP = 2;
const pos = (base: string, offset: number) => `calc(${base} + ${(offset - 1).toFixed(2)}px)`;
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
      return [pos(x, sx * (R + GAP) * Math.cos(a)), pos(y, sy * (R + GAP) * Math.sin(a))];
    }),
  ),
  [pos("50%", 0), pos("0px", -GAP)],
  [pos("50%", 0), pos("100%", GAP)],
  [pos("0px", -GAP), pos("50%", 0)],
  [pos("100%", GAP), pos("50%", 0)],
];

export const WAITING_ORANGE = "#f0883e";

export const PulseDots: React.FC<{ waiting?: boolean }> = ({ waiting }) => {
  const [timing] = useState(() =>
    RING.map(() => ({ animationDelay: `${-Math.random() * 2.4}s`, animationDuration: `${1.2 + Math.random() * 1.2}s` })),
  );
  return (
    <>
      {RING.map(([left, top], i) => (
        <span key={i} aria-hidden className="pulse-dot" style={{ left, top, ...(waiting ? { animation: "none", opacity: 1, background: WAITING_ORANGE } : timing[i]) }} />
      ))}
    </>
  );
};
