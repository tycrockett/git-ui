import React, { useEffect } from "react";
import { BroomIcon, DoorOpenIcon, HandPalmIcon, type Icon } from "@phosphor-icons/react";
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
  icon: Icon;
  color: string;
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
    { key: "a", label: "Close all", description: "Close the tab and all files & terminals in it", icon: BroomIcon, color: "var(--theme-error)", run: onCloseAll, primary: true },
    { key: "s", label: "Close tab", description: "Remove the tab but keep its files & terminals", icon: DoorOpenIcon, color: "var(--theme-accent)", run: onCloseTab },
    { key: "d", label: "Cancel", description: "Keep the tab", icon: HandPalmIcon, color: "var(--theme-fg-muted)", run: onCancel },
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
        className="max-w-[90vw] rounded-lg shadow-2xl dropdown-animate-in"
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
        <div className="flex gap-3 px-4 pb-4">
          {actions.map((action) => (
            <div key={action.key} className="flex flex-col items-center gap-2">
              <button
                autoFocus={action.primary}
                onClick={action.run}
                title={action.description}
                className="flex h-28 w-28 flex-col items-center justify-center gap-2 rounded-xl [--mix:12%] hover:[--mix:24%] focus:[--mix:24%] focus:outline-none"
                style={{
                  background: `color-mix(in srgb, ${action.color} var(--mix), var(--theme-bg-surface))`,
                  border: `1px solid color-mix(in srgb, ${action.color} 40%, transparent)`,
                }}
              >
                <action.icon size={40} weight="duotone" style={{ color: action.color }} />
                <span className="text-xs font-semibold" style={{ color: "var(--theme-fg)" }}>
                  {action.label}
                </span>
              </button>
              <kbd
                className="flex h-6 min-w-6 items-center justify-center rounded-md border border-b-[3px] px-1.5 text-xs font-bold uppercase"
                style={{
                  background: "var(--theme-bg-surface)",
                  borderColor: `color-mix(in srgb, ${action.color} 50%, var(--theme-border))`,
                  color: action.color,
                }}
              >
                {action.key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
