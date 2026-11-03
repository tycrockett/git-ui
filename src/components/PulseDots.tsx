import React, { useState } from "react";

const STEPS = 5;
const at = (t: number) => `calc(-3px + (100% + 4px) * ${t / STEPS})`;
const RING = [
  ...Array.from({ length: STEPS + 1 }, (_, i) => [at(i), at(0)]),
  ...Array.from({ length: STEPS + 1 }, (_, i) => [at(i), at(STEPS)]),
  ...Array.from({ length: STEPS - 1 }, (_, i) => [at(0), at(i + 1)]),
  ...Array.from({ length: STEPS - 1 }, (_, i) => [at(STEPS), at(i + 1)]),
];

export const PulseDots: React.FC = () => {
  const [timing] = useState(() =>
    RING.map(() => ({ animationDelay: `${-Math.random() * 2.4}s`, animationDuration: `${1.2 + Math.random() * 1.2}s` })),
  );
  return (
    <>
      {RING.map(([left, top], i) => (
        <span key={i} aria-hidden className="pulse-dot" style={{ left, top, ...timing[i] }} />
      ))}
    </>
  );
};
