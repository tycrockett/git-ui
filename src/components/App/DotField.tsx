import React, { useCallback, useEffect, useLayoutEffect, useRef } from "react";

const MASK: React.CSSProperties = {
  maskImage: "radial-gradient(circle, #000 1px, transparent 1.6px)",
  maskSize: "10px 10px",
};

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
    tint.style.background = [...glows, "rgba(255, 255, 255, 0.09)"].join(", ");
  }, []);

  useLayoutEffect(paint);

  useEffect(() => {
    const box = tintRef.current?.parentElement;
    const spot = spotRef.current;
    if (!box || !spot) return;
    let frame = 0;
    const onMove = (e: MouseEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const b = box.getBoundingClientRect();
        spot.style.setProperty("--mx", `${e.clientX - b.left}px`);
        spot.style.setProperty("--my", `${e.clientY - b.top}px`);
        spot.style.opacity = "1";
      });
    };
    const onLeave = () => {
      cancelAnimationFrame(frame);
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
      <div ref={tintRef} aria-hidden className="absolute inset-0 -z-10 pointer-events-none" style={MASK} />
      <div
        ref={spotRef}
        aria-hidden
        className="absolute inset-0 -z-10 pointer-events-none"
        style={{ ...MASK, opacity: 0, transition: "opacity 300ms ease-out" }}
      >
        <div
          className="absolute inset-0"
          style={{
            background: "radial-gradient(circle 90px at var(--mx) var(--my), rgba(255, 255, 255, 0.6), transparent)",
            animation: "dotSpotPulse 1.6s ease-in-out infinite",
          }}
        />
      </div>
    </>
  );
};
