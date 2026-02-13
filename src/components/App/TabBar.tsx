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
      {tabs?.map((tab: string) => (
        <div
          key={tab + currentDirectory}
          className="[-webkit-app-region:no-drag] min-w-max flex items-center justify-between gap-2 rounded-md px-1 cursor-pointer"
          style={{
            background: "var(--theme-bg-surface)",
            color: currentDirectory === tab ? "var(--theme-accent)" : "var(--theme-fg)",
          }}
          onClick={() => onTabClick(tab)}
        >
          <p key={tab}>{tab.split("/").pop() || ""}</p>
          <button
            onClick={(e) => onTabRemove(e, tab)}
            className="rounded-md cursor-pointer"
          >
            <XIcon size={16} style={{ color: "var(--theme-fg)" }} />
          </button>
        </div>
      ))}
    </div>
  );
};
