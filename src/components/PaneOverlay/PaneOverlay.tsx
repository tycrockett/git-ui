import { useEffect, useRef, useState } from "react";
import { useAtomValue, getDefaultStore } from "jotai";
import { paneOverlayActiveAtom, deactivatePaneOverlayAtom } from "../../stores/paneOverlayStore";
import { activateWorkspaceOverlayAtom } from "../../stores/workspaceOverlayStore";
import { columnsStateAtom, paneActionAtom } from "../../stores/editorStore";
import { isAvailable, keepsOverlayOpen, type PaneAction } from "../../services/panes/paneActions";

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
  // The pressed cap depresses on the way out. The action still fires
  // immediately — delaying a real split to play an animation would just make
  // the chord feel laggy to the person who uses it most.
  const [pressed, setPressed] = useState<PaneAction | null>(null);

  useEffect(() => {
    if (!active) return;
    setPressed(null);

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // useKeyboardShortcuts bails while we are up, so Esc and the chord can only be handled here.
      if (e.key === "Escape") {
        store.set(deactivatePaneOverlayAtom);
        return;
      }
      if (e.key === "'" && (e.metaKey || e.ctrlKey)) {
        store.set(deactivatePaneOverlayAtom);
        store.set(activateWorkspaceOverlayAtom);
        return;
      }

      const action = resolve(e);
      if (!action) return;
      // Unavailable actions are dimmed, not silently swallowed — leave the panel open.
      if (!isAvailable(store.get(columnsStateAtom), action)) return;

      setPressed(action);
      store.set(paneActionAtom, action);
      // Sticky actions repeat, so the cap has to spring back on its own.
      if (keepsOverlayOpen(action)) setTimeout(() => setPressed(null), 120);
      else store.set(deactivatePaneOverlayAtom);
    };

    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [active, store]);

  // `pressed` outlives `active` by one animation so the cap can depress on exit.
  const exiting = !active && pressed !== null;
  if (!active && !exiting) return null;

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
        className={exiting ? "animate-pane-exit" : "animate-hint-pop"}
        // Guard the target: the rows' own rise-in animationend bubbles up here
        // and would tear the panel down before its exit finished.
        onAnimationEnd={(e) => {
          if (exiting && e.target === e.currentTarget) setPressed(null);
        }}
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
          <div
            key={i}
            className="animate-rise-in"
            style={{
              display: "flex",
              gap: 8,
              marginBottom: 6,
              animationDelay: exiting ? "0ms" : `calc(${i} * var(--juice-stagger))`,
            }}
          >
            {row.map((entry) => {
              const enabled = isAvailable(columns, entry.action);
              const isPressed = pressed === entry.action;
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
                    background: isPressed
                      ? "var(--theme-bg-hover)"
                      : enabled
                        ? "var(--theme-bg-lighter)"
                        : "transparent",
                    transition: "opacity 140ms var(--ease-snap), background 100ms var(--ease-snap)",
                  }}
                >
                  <span
                    style={{
                      background: enabled ? "var(--theme-accent)" : "var(--theme-bg-hover)",
                      color: enabled ? "var(--theme-bg)" : "var(--theme-fg-muted)",
                      fontWeight: 700,
                      lineHeight: 1,
                      padding: "3px 5px",
                      borderRadius: 4,
                      minWidth: 24,
                      textAlign: "center",
                      // The 2px ledger is the keycap's side wall; collapsing it
                      // on press is what makes the key read as travelling down.
                      boxShadow: isPressed
                        ? "0 0 0 var(--theme-bg-hover)"
                        : `0 2px 0 ${enabled ? "var(--theme-accent-muted)" : "var(--theme-border)"}`,
                      translate: isPressed ? "0 2px" : "0 0",
                      transition: "translate 90ms var(--ease-snap), box-shadow 90ms var(--ease-snap)",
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
        <div style={{ marginTop: 10, color: "var(--theme-fg-faint)", fontSize: 10 }}>Move keys stay open · Esc to close · ⌘' for workspaces</div>
      </div>
    </div>
  );
}
