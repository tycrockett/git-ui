import { useEffect, useRef, useState } from "react";
import { useAtomValue, getDefaultStore } from "jotai";
import {
  workspaceOverlayActiveAtom,
  deactivateWorkspaceOverlayAtom,
} from "../../stores/workspaceOverlayStore";
import { activatePaneOverlayAtom } from "../../stores/paneOverlayStore";
import { settingsAtom, workspaceActionAtom, workspaceStateFrom } from "../../stores/directoryStore";
import {
  activeTab,
  isAvailable,
  keepsOverlayOpen,
  neighborPath,
  type WorkspaceAction,
} from "../../services/workspaces/workspaceActions";
import type { Tab } from "../../types/app";

type Row = { keys: string; label: string; action: WorkspaceAction };

const ROWS: Row[][] = [
  [
    { keys: "R", label: "Move up", action: "move-up" },
    { keys: "F", label: "Move down", action: "move-down" },
  ],
  [
    { keys: "E", label: "Prev workspace", action: "prev" },
    { keys: "D", label: "Next workspace", action: "next" },
  ],
  [
    { keys: "P", label: "Pin / unpin", action: "pin" },
    { keys: "H", label: "Hide", action: "hide" },
  ],
  [{ keys: "G", label: "Next group", action: "group" }],
  [{ keys: "X", label: "Close…", action: "close" }],
];

const BY_KEY: Record<string, WorkspaceAction> = Object.fromEntries(
  ROWS.flat().map((r) => [r.keys, r.action])
);

function resolve(e: KeyboardEvent): WorkspaceAction | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return null;
  return BY_KEY[e.key.toUpperCase()] ?? null;
}

type Props = {
  onSwitch: (path: string) => void;
  onClose: (tab: Tab) => void;
};

export function WorkspaceOverlay({ onSwitch, onClose }: Props) {
  const active = useAtomValue(workspaceOverlayActiveAtom);
  const settings = useAtomValue(settingsAtom);
  const store = useRef(getDefaultStore()).current;
  const [pressed, setPressed] = useState<WorkspaceAction | null>(null);
  // App re-creates these every render; a ref keeps them out of the effect deps
  // so the listener isn't torn down and reinstalled on every unrelated render.
  const callbacks = useRef({ onSwitch, onClose });
  callbacks.current = { onSwitch, onClose };

  const state = workspaceStateFrom(settings);

  useEffect(() => {
    if (!active) return;
    setPressed(null);

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // useKeyboardShortcuts bails while we are up, so Esc and the chord can only be handled here.
      if (e.key === "Escape") {
        store.set(deactivateWorkspaceOverlayAtom);
        return;
      }
      if (e.key === "'" && (e.metaKey || e.ctrlKey)) {
        store.set(deactivateWorkspaceOverlayAtom);
        store.set(activatePaneOverlayAtom);
        return;
      }

      const action = resolve(e);
      if (!action) return;
      // Unavailable actions are dimmed, not silently swallowed — leave the panel open.
      const live = workspaceStateFrom(store.get(settingsAtom));
      if (!isAvailable(live, action)) return;

      setPressed(action);
      if (action === "prev" || action === "next") {
        // `cd`, not a raw directory write — that is what feeds switchWorkspaceAtom.
        const path = neighborPath(live, action === "prev" ? -1 : 1);
        if (path) callbacks.current.onSwitch(path);
      } else if (action === "close") {
        const tab = activeTab(live);
        if (tab) callbacks.current.onClose(tab);
      } else {
        store.set(workspaceActionAtom, action);
      }

      // Sticky actions repeat, so the cap has to spring back on its own.
      if (keepsOverlayOpen(action)) setTimeout(() => setPressed(null), 120);
      else store.set(deactivateWorkspaceOverlayAtom);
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
          Workspaces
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
              const enabled = isAvailable(state, entry.action);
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
        <div style={{ marginTop: 10, color: "var(--theme-fg-faint)", fontSize: 10 }}>Move keys stay open · Esc to close · ⌘' for panes</div>
      </div>
    </div>
  );
}
