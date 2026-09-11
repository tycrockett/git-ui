import React from "react";

// Hard 45° angles and a concave back, lit from the top-left: the body's own
// opacity is the shade facet, so the bevel costs one extra path instead of three.
const BODY = "M5 2 L21 12 L5 22 L5 16 L11 12 L5 8 Z";
const LIGHT = "M5 2 L21 12 L18 12 L5 5 Z";

export function BarbCaret({
  size = 11,
  className = "",
  style,
}: {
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
      <path d={BODY} fill="currentColor" opacity={0.55} />
      <path d={LIGHT} fill="currentColor" />
    </svg>
  );
}
