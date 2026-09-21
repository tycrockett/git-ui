import React from "react";

const EASE = "200ms var(--ease-snap)";

// Closed is the plate on edge — a 45° square. Opening flattens it to the isometric
// top of a stack and slides the lower plates out from behind it.
const LINES = ["M3 12.5 12 17 21 12.5", "M3 17 12 21.5 21 17"];

// Folded keeps one plate, tucked up-right instead of stacked below. Scaled so the
// far arm clears the diamond's vertex without running past the 24-unit viewBox.
const FOLDED = "translate(3px, -2.5px) scale(0.85)";

export function StackCaret({
  open,
  folded = false,
  size = 12,
  className = "",
  style,
}: {
  open: boolean;
  folded?: boolean;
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
        fill="currentColor"
        d="M12 3 21 12 12 21 3 12Z"
        style={{
          transformBox: "fill-box",
          transformOrigin: "center",
          transform: open ? "translateY(-4px) scaleY(0.52)" : "none",
          transition: `transform ${EASE}`,
        }}
      />
      {LINES.map((d, i) => {
        const tucked = folded && i === 0;
        return (
          <path
            key={d}
            d={d}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{
              transformBox: "fill-box",
              transformOrigin: "center",
              opacity: open || tucked ? 1 : 0,
              transform: open ? "none" : tucked ? FOLDED : "translateY(-5px)",
              transition: `opacity ${EASE}, transform ${EASE}`,
              transitionDelay: open ? `calc(var(--juice-stagger) * ${i + 1})` : "0ms",
            }}
          />
        );
      })}
    </svg>
  );
}
