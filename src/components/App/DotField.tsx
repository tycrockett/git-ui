import React, { useCallback, useEffect, useLayoutEffect, useRef } from "react";

const MASK: React.CSSProperties = {
  maskImage: "radial-gradient(circle, #000 1.4px, transparent 2px)",
  maskSize: "4px 4px",
};

// Every 4th dot per layer, each on its own beat, so neighbours drift apart instead of breathing in unison.
const PULSE = [
  { at: "0px 0px", anim: "dotFieldPulse 3.1s ease-in-out infinite" },
  { at: "4px 0px", anim: "dotFieldPulse 3.7s ease-in-out -1.2s infinite" },
  { at: "0px 4px", anim: "dotFieldPulse 4.3s ease-in-out -2.5s infinite" },
  { at: "4px 4px", anim: "dotFieldPulse 2.9s ease-in-out -0.7s infinite" },
];

// One masked layer per effect, not a node per dot: the whole field is a few paints, not thousands of animations.
export const DotField: React.FC = () => {
  const tintRef = useRef<HTMLDivElement>(null);
  const spotRef = useRef<HTMLDivElement>(null);

  const paint = useCallback(() => {
    const tint = tintRef.current;
    const box = tint?.parentElement;
    if (!tint || !box) return;
    const b = box.getBoundingClientRect();
    const glows = [...box.querySelectorAll<HTMLElement>("[data-tab-color]")].flatMap((el) => {
      const r = el.getBoundingClientRect();
      if (!r.height || r.bottom < b.top || r.top > b.bottom) return [];
      const x = r.left - b.left + r.width / 2;
      const y = r.top - b.top + r.height / 2;
      return [
        `radial-gradient(${r.width / 2 + 40}px ${r.height / 2 + 40}px at ${x}px ${y}px, color-mix(in srgb, ${el.dataset.tabColor} 55%, transparent), transparent)`,
      ];
    });
    const background = [...glows, "rgba(255, 255, 255, 0.09)"].join(", ");
    for (const layer of tint.children) (layer as HTMLElement).style.background = background;
  }, []);

  useLayoutEffect(paint);

  useEffect(() => {
    const box = tintRef.current?.parentElement;
    const spot = spotRef.current;
    if (!box || !spot) return;
    let frame = 0;
    let target: [number, number] | null = null;
    let head: [number, number] = [0, 0];
    let tail: [number, number] = [0, 0];
    const ease = (a: [number, number], b: [number, number], k: number): [number, number] => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    // The tail eases after the head, so a stopped cursor leaves a short streak that catches up instead of snapping.
    const step = () => {
      if (!target) return;
      head = ease(head, target, 0.35);
      tail = ease(tail, head, 0.12);
      spot.style.setProperty("--mx", `${head[0]}px`);
      spot.style.setProperty("--my", `${head[1]}px`);
      spot.style.setProperty("--tx", `${tail[0]}px`);
      spot.style.setProperty("--ty", `${tail[1]}px`);
      frame = Math.hypot(tail[0] - target[0], tail[1] - target[1]) > 0.5 ? requestAnimationFrame(step) : 0;
    };
    const onMove = (e: MouseEvent) => {
      const b = box.getBoundingClientRect();
      const p: [number, number] = [e.clientX - b.left, e.clientY - b.top];
      if (!target) head = tail = p;
      target = p;
      spot.style.opacity = "1";
      if (!frame) frame = requestAnimationFrame(step);
    };
    const onLeave = () => {
      target = null;
      cancelAnimationFrame(frame);
      frame = 0;
      spot.style.opacity = "0";
    };
    const ro = new ResizeObserver(paint);
    ro.observe(box);
    box.addEventListener("mousemove", onMove);
    box.addEventListener("mouseleave", onLeave);
    box.addEventListener("scroll", paint, true);
    box.addEventListener("transitionend", paint);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      box.removeEventListener("mousemove", onMove);
      box.removeEventListener("mouseleave", onLeave);
      box.removeEventListener("scroll", paint, true);
      box.removeEventListener("transitionend", paint);
    };
  }, [paint]);

  return (
    <>
      <div ref={tintRef} aria-hidden className="absolute inset-0 -z-10 pointer-events-none">
        {PULSE.map(({ at, anim }) => (
          <div
            key={at}
            className="absolute inset-0"
            style={{ maskImage: MASK.maskImage, maskSize: "8px 8px", maskPosition: at, animation: anim }}
          />
        ))}
      </div>
      <div
        ref={spotRef}
        aria-hidden
        className="absolute inset-0 -z-10 pointer-events-none"
        style={{ ...MASK, opacity: 0, transition: "opacity 600ms ease-out" }}
      >
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(circle 90px at var(--mx) var(--my), rgba(255, 255, 255, 0.6), transparent), radial-gradient(circle 60px at var(--tx) var(--ty), rgba(255, 255, 255, 0.3), transparent)",
            animation: "dotSpotPulse 1.6s ease-in-out infinite",
          }}
        />
      </div>
    </>
  );
};
