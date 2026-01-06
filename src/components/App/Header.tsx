import React from "react";
import { TabBar } from "./TabBar";
import { StatusBar } from "./StatusBar";

interface HeaderProps {
  directory: string;
  home: string;
  tabs: string[];
  currentBranch?: string;
  statusMessage?: string;
  onTabClick: (tab: string) => void;
  onTabRemove: (e: React.MouseEvent<HTMLButtonElement>, tab: string) => void;
}

export const Header: React.FC<HeaderProps> = ({
  directory,
  home,
  tabs,
  currentBranch,
  statusMessage,
  onTabClick,
  onTabRemove,
}) => {
  return (
    <div className="[-webkit-app-region:drag] sticky top-0 z-10 bg-gradient-to-br from-zinc-700 to-zinc-900 p-2 rounded-md grid gap-1">
      <p className="text-neutral-400 min-w-max rounded-md px-2 mr-2">
        {directory.replace(home, "~")}
      </p>
      <TabBar
        tabs={tabs}
        currentDirectory={directory}
        onTabClick={onTabClick}
        onTabRemove={onTabRemove}
      />
      <StatusBar currentBranch={currentBranch} message={statusMessage} />
    </div>
  );
};
