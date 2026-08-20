import { useEffect, useRef } from "react";
import { useAtomValue, getDefaultStore } from "jotai";
import { paneOverlayActiveAtom, deactivatePaneOverlayAtom } from "../../stores/paneOverlayStore";
import { columnsStateAtom, paneActionAtom } from "../../stores/editorStore";
import { isAvailable, type PaneAction } from "../../services/panes/paneActions";

type Row = { keys: string; label: string; action: PaneAction };

const ROWS: Row[][] = [
  [
    { keys: "E", label: "Split left", action: "split-left" },
    { keys: "R", label: "Split right", action: "split-right" },
  ],
  [
    { keys: "D", label: "Move tab left", action: "move-left" },
    { keys: "F", label: "Move tab right", action: "move-right" },
  ],
  [
    { keys: "C", label: "Focus column \u2190", action: "focus-left" },
    { keys: "V", label: "Focus column \u2192", action: "focus-right" },
  ],
  [
    { keys: "Q", label: "Reorder tab \u2190", action: "reorder-left" },
    { keys: "W", label: "Reorder tab \u2192", action: "reorder-right" },
  ],
  [
    { keys: "A", label: "Rotate columns", action: "rotate" },
    { keys: "S", label: "Equalize widths", action: "equalize" },
  ],
  [{ keys: "Z", label: "Maximize / restore", action: "maximize" }],
];

const BY_KEY: Record<string, PaneAction> = Object.fromEntries(
  ROWS.flat().map((r) => [r.keys, r.action])
);

function resolve(e: KeyboardEvent): PaneAction | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return null;
  return BY_KEY[e.key.toUpperCase()] ?? null;
}

export function PaneOverlay() {
  const active = useAtomValue(paneOverlayActiveAtom);
  const columns = useAtomValue(columnsStateAtom);
  const store = useRef(getDefaultStore()).current;

  useEffect(() => {
    if (!active) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // The opening chord toggles: useKeyboardShortcuts bails while we are up, so it can only close here.
      if (e.key === "Escape" || (e.key === "\\" && (e.metaKey || e.ctrlKey))) {
        store.set(deactivatePaneOverlayAtom);
        return;
      }

      const action = resolve(e);
      if (!action) return;
      // Unavailable actions are dimmed, not silently swallowed.
      if (!isAvailable(store.get(columnsStateAtom), action)) return;

      store.set(paneActionAtom, action);
    };

    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [active, store]);

  if (!active) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        pointerEvents: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        className="animate-hint-pop"
        style={{
          background: "var(--theme-bg-widget)",
          border: "1px solid var(--theme-border)",
          borderRadius: 10,
          padding: "16px 18px",
          boxShadow: "0 12px 40px rgba(0,0,0,0.45)",
          fontFamily: "monospace",
          fontSize: 12,
          color: "var(--theme-fg)",
          minWidth: 380,
        }}
      >
        <div
          style={{
            fontSize: 10,
            letterSpacing: 1.5,
            textTransform: "uppercase",
            color: "var(--theme-fg-faint)",
            marginBottom: 12,
          }}
        >
          Panes
        </div>
        {ROWS.map((row, i) => (
          <div key={i} style={{ display: "flex", gap: 8, marginBottom: 6 }}>
            {row.map((entry) => {
              const enabled = isAvailable(columns, entry.action);
              return (
                <div
                  key={entry.action}
                  style={{
                    flex: 1,
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    opacity: enabled ? 1 : 0.25,
                    padding: "4px 6px",
                    borderRadius: 4,
                    background: enabled ? "var(--theme-bg-lighter)" : "transparent",
                  }}
                >
                  <span
                    style={{
                      background: enabled ? "var(--theme-accent)" : "var(--theme-bg-hover)",
                      color: enabled ? "var(--theme-bg)" : "var(--theme-fg-muted)",
                      fontWeight: 700,
                      lineHeight: 1,
                      padding: "3px 5px",
                      borderRadius: 3,
                      minWidth: 24,
                      textAlign: "center",
                    }}
                  >
                    {entry.keys}
                  </span>
                  <span style={{ whiteSpace: "nowrap" }}>{entry.label}</span>
                </div>
              );
            })}
          </div>
        ))}
        <div style={{ marginTop: 10, color: "var(--theme-fg-faint)", fontSize: 10 }}>Esc or ⌘\ to close</div>
      </div>
    </div>
  );
}
