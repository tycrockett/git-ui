import React, { useEffect } from "react";
import type { Tab } from "../../types/app";

interface CloseTabModalProps {
  tab: Tab | null;
  onCloseAll: () => void;
  onCloseTab: () => void;
  onCancel: () => void;
}

interface Action {
  key: string;
  label: string;
  description: string;
  run: () => void;
  primary?: boolean;
}

export const CloseTabModal: React.FC<CloseTabModalProps> = ({
  tab,
  onCloseAll,
  onCloseTab,
  onCancel,
}) => {
  const actions: Action[] = [
    { key: "a", label: "Close all", description: "Close the tab and all files & terminals in it", run: onCloseAll, primary: true },
    { key: "s", label: "Close tab", description: "Remove the tab but keep its files & terminals", run: onCloseTab },
    { key: "d", label: "Cancel", description: "Keep the tab", run: onCancel },
  ];

  useEffect(() => {
    if (!tab) return;
    // Capture on window so this preempts the global keydown handler (which is a
    // capture-phase listener on document) — stopPropagation keeps shortcuts and
    // text input from reacting while the modal is open.
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      const action = key === "escape" ? actions[2] : actions.find((a) => a.key === key);
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      action.run();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [tab, onCloseAll, onCloseTab, onCancel]);

  if (!tab) return null;

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center"
      style={{ background: "rgba(0,0,0,0.45)" }}
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-hint-group="overlay"
        className="w-[420px] max-w-[90vw] rounded-lg shadow-2xl dropdown-animate-in"
        style={{
          background: "var(--theme-bg-widget)",
          border: "1px solid var(--theme-border)",
          color: "var(--theme-fg)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 pt-4 pb-3">
          <p className="text-sm font-semibold">Close tab</p>
          <p className="mt-1 text-xs" style={{ color: "var(--theme-fg-muted)" }}>
            <span className="font-medium" style={{ color: "var(--theme-fg)" }}>{tab.name}</span>
          </p>
        </div>
        <div className="flex flex-col gap-1 px-2 pb-2">
          {actions.map((action) => (
            <button
              key={action.key}
              autoFocus={action.primary}
              onClick={action.run}
              className="group flex items-center justify-between gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-[var(--theme-bg-hover)] focus:bg-[var(--theme-bg-hover)] focus:outline-none"
            >
              <span className="flex flex-col">
                <span className="text-sm" style={{ color: action.primary ? "var(--theme-accent)" : "var(--theme-fg)" }}>
                  {action.label}
                </span>
                <span className="text-[11px]" style={{ color: "var(--theme-fg-muted)" }}>
                  {action.description}
                </span>
              </span>
              <kbd
                className="flex h-5 min-w-5 items-center justify-center rounded px-1.5 text-[11px] font-medium uppercase"
                style={{
                  background: "var(--theme-bg-surface)",
                  border: "1px solid var(--theme-border)",
                  color: "var(--theme-fg-muted)",
                }}
              >
                {action.key}
              </kbd>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
