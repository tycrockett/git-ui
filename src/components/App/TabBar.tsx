import React from "react";
import { XIcon } from "@phosphor-icons/react";

interface TabBarProps {
  tabs: string[];
  currentDirectory: string;
  onTabClick: (tab: string) => void;
  onTabRemove: (e: React.MouseEvent<HTMLButtonElement>, tab: string) => void;
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  currentDirectory,
  onTabClick,
  onTabRemove,
}) => {
  return (
    <div
      className="flex items-center gap-0.5 flex-wrap py-1"
    >
      {tabs?.map((tab: string) => {
        const isActive = currentDirectory === tab;
        return (
        <div
          key={tab + currentDirectory}
          className="[-webkit-app-region:no-drag] min-w-max flex items-center justify-between gap-2 rounded-md px-1 py-0.5 cursor-pointer transition-colors"
          style={{
            background: isActive ? "var(--theme-bg-surface)" : "transparent",
            color: isActive ? "var(--theme-accent)" : "var(--theme-fg-muted)",
            border: isActive ? "1px solid var(--theme-border)" : "1px solid transparent",
          }}
          onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = "var(--theme-bg-hover)"; }}
          onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = "transparent"; }}
          onClick={() => onTabClick(tab)}
        >
          <p key={tab}>{tab.split("/").pop() || ""}</p>
          <button
            onClick={(e) => onTabRemove(e, tab)}
            className="rounded-md cursor-pointer"
          >
            <XIcon size={16} style={{ color: isActive ? "var(--theme-accent)" : "var(--theme-fg-muted)" }} />
          </button>
        </div>
        );
      })}
    </div>
  );
};
