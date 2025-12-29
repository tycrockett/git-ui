import React from "react";
import clsx from "clsx";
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
      className="flex items-center gap-0.5 flex-wrap border-t border-neutral-800 py-1"
      style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
    >
      {tabs?.map((tab: string) => (
        <div
          key={tab + currentDirectory}
          className={clsx(
            "min-w-max flex items-center justify-between gap-2 rounded-md px-1 hover:bg-neutral-700 bg-neutral-800 cursor-pointer",
            currentDirectory === tab ? "text-indigo-500" : "text-white"
          )}
          onClick={() => onTabClick(tab)}
        >
          <p key={tab}>{tab.split("/").pop() || ""}</p>
          <button
            onClick={(e) => onTabRemove(e, tab)}
            className="hover:bg-neutral-800 rounded-md cursor-pointer"
          >
            <XIcon size={16} className="text-white" />
          </button>
        </div>
      ))}
    </div>
  );
};
