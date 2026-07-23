// Small inline SVG accents for the Forge. Colored via currentColor / theme
// tokens so they recolor with the active theme (all 11 themes).

export function ForgeCrest() {
  return (
    <svg
      width={26}
      height={26}
      viewBox="0 0 24 24"
      aria-hidden
      style={{ color: "var(--theme-accent)", flexShrink: 0 }}
    >
      {/* heraldic shield */}
      <path
        d="M12 2 L20 5 V11 C20 16 16.5 20 12 22 C7.5 20 4 16 4 11 V5 Z"
        stroke="currentColor"
        strokeWidth="1.4"
        fill="none"
      />
      {/* forge hammer */}
      <rect x="8.4" y="7.6" width="7.2" height="2.6" rx="0.5" fill="currentColor" />
      <rect x="11.2" y="9.6" width="1.6" height="7" rx="0.5" fill="currentColor" />
    </svg>
  );
}

export function ForgeDivider() {
  return (
    <div className="flex items-center gap-2 px-4 py-1" aria-hidden>
      <div className="flex-1 h-px" style={{ background: "var(--theme-border)" }} />
      <svg width="10" height="10" viewBox="0 0 10 10" style={{ color: "var(--theme-accent)" }}>
        <path d="M5 0 L10 5 L5 10 L0 5 Z" fill="currentColor" />
      </svg>
      <div className="flex-1 h-px" style={{ background: "var(--theme-border)" }} />
    </div>
  );
}
