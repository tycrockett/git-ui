import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { PushPinIcon } from "@phosphor-icons/react";
import { sidebarModeAtom, toggleWorkspacesPanelAtom } from "../../stores/searchStore";
import { sidebarVisibleAtom } from "../../stores/editorStore";

interface PinnedToggleProps {
  count: number;
}

export const PinnedToggle: React.FC<PinnedToggleProps> = ({ count }) => {
  const mode = useAtomValue(sidebarModeAtom);
  const sidebarVisible = useAtomValue(sidebarVisibleAtom);
  const toggle = useSetAtom(toggleWorkspacesPanelAtom);
  const active = sidebarVisible && mode === "workspaces";

  const title = `${active ? "Hide" : "Show"} workspaces (⌘0)`;

  return (
    <button
      onClick={() => toggle()}
      title={title}
      className="[-webkit-app-region:no-drag] relative flex items-center justify-center w-6 h-6 rounded-md cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
      style={{ color: active ? "var(--theme-accent)" : "var(--theme-fg-muted)" }}
    >
      <PushPinIcon size={16} weight={active ? "fill" : "regular"} />
      {count > 0 && !active && (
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
