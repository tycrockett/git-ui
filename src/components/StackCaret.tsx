import React from "react";

const EASE = "200ms var(--ease-snap)";

// Closed is the plate on edge — a 45° square. Opening flattens it to the isometric
// top of a stack and slides the lower plates out from behind it.
const LINES = ["M3 12.5 12 17 21 12.5", "M3 17 12 21.5 21 17"];

// The chips state's single plate: the diamond's own right edge, drawn behind it and
// slid out sideways, so only the crescent that clears the face reads.
const SHELF = "M12 3 21 12 12 21";
const SHIFT = 2;

export function StackCaret({
  open,
  chips = false,
  size = 12,
  className = "",
  style,
}: {
  open: boolean;
  chips?: boolean;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      className={`flex-shrink-0 ${className}`}
      style={style}
    >
      <path
        d={SHELF}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{
          opacity: chips ? 1 : 0,
          transform: chips ? `translateX(${SHIFT}px)` : "none",
          transition: `opacity ${EASE}, transform ${EASE}`,
        }}
      />
      <path
        fill="currentColor"
        d="M12 3 21 12 12 21 3 12Z"
        style={{
          transformBox: "fill-box",
          transformOrigin: "center",
          transform: open
            ? "translateY(-4px) scaleY(0.52)"
            : chips
              ? `translateX(${-SHIFT}px)`
              : "none",
          transition: `transform ${EASE}`,
        }}
      />
      {LINES.map((d, i) => (
        <path
          key={d}
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            opacity: open ? 1 : 0,
            transform: open ? "none" : "translateY(-5px)",
            transition: `opacity ${EASE}, transform ${EASE}`,
            transitionDelay: open ? `calc(var(--juice-stagger) * ${i + 1})` : "0ms",
          }}
        />
      ))}
    </svg>
  );
}
