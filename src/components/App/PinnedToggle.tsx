import React from "react";
import { useAtom } from "jotai";
import { PushPinIcon } from "@phosphor-icons/react";
import { pinnedTabsVisibleAtom } from "../../stores/directoryStore";

interface PinnedToggleProps {
  count: number;
}

export const PinnedToggle: React.FC<PinnedToggleProps> = ({ count }) => {
  const [visible, setVisible] = useAtom(pinnedTabsVisibleAtom);

  const title = count
    ? `${visible ? "Hide" : "Show"} ${count} pinned ${count === 1 ? "directory" : "directories"} (⌘0)`
    : "No pinned directories (⌘0). Right-click a tab to pin it.";

  return (
    <button
      onClick={() => setVisible((v) => !v)}
      title={title}
      className="[-webkit-app-region:no-drag] relative flex items-center justify-center w-6 h-6 rounded-md cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
      style={{ color: visible ? "var(--theme-accent)" : "var(--theme-fg-muted)" }}
    >
      <PushPinIcon size={16} weight={visible ? "fill" : "regular"} />
      {count > 0 && !visible && (
        <span
          className="absolute -top-1 -right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-0.5 text-[9px] font-medium leading-none"
          style={{ background: "var(--theme-accent)", color: "var(--theme-bg)" }}
        >
          {count}
        </span>
      )}
    </button>
  );
};
