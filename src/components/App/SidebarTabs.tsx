import React from "react";
import { useAtom, useSetAtom } from "jotai";
import { FolderIcon, StackIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { sidebarModeAtom } from "../../stores/searchStore";
import { sidebarVisibleAtom } from "../../stores/editorStore";

type Mode = "files" | "workspaces" | "search";

const TABS: { mode: Mode; Icon: React.ComponentType<any>; label: string }[] = [
  { mode: "workspaces", Icon: StackIcon, label: "Workspaces" },
  { mode: "files", Icon: FolderIcon, label: "Directory" },
  { mode: "search", Icon: MagnifyingGlassIcon, label: "Search (⌘⇧F)" },
];

// The frameless window has no native title bar, so this bar doubles as the
// window drag handle ([-webkit-app-region:drag]); the buttons opt out.
export const SidebarTabs: React.FC = () => {
  const [mode, setMode] = useAtom(sidebarModeAtom);
  const setVisible = useSetAtom(sidebarVisibleAtom);

  return (
    <div className="[-webkit-app-region:drag] flex items-center gap-1 px-2 py-1.5">
      {TABS.map(({ mode: m, Icon, label }) => {
        const active = mode === m;
        return (
          <button
            key={m}
            onClick={() => {
              setMode(m);
              setVisible(true);
            }}
            title={label}
            className="[-webkit-app-region:no-drag] flex items-center justify-center w-7 h-7 rounded-md cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
            style={{
              color: active ? "var(--theme-accent)" : "var(--theme-fg-muted)",
              background: active ? "var(--theme-bg-surface)" : "transparent",
            }}
          >
            <Icon size={16} weight={active ? "fill" : "regular"} />
          </button>
        );
      })}
    </div>
  );
};
