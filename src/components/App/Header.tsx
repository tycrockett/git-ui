import React from "react";
import { TabBar } from "./TabBar";
import { StatusBar } from "./StatusBar";
import { CaretRightIcon } from "@phosphor-icons/react";

interface HeaderProps {
  directory: string;
  home: string;
  tabs: string[];
  currentBranch?: string;
  defaultBranch?: string;
  statusMessage?: string;
  onTabClick: (tab: string) => void;
  onTabRemove: (e: React.MouseEvent<HTMLButtonElement>, tab: string) => void;
}

export const Header: React.FC<HeaderProps> = ({
  directory,
  home,
  tabs,
  currentBranch,
  defaultBranch,
  statusMessage,
  onTabClick,
  onTabRemove,
}) => {
  return (
    <div className="[-webkit-app-region:drag] sticky top-0 z-10 bg-gradient-to-br from-zinc-700 to-zinc-900 p-2 rounded-md grid gap-2">
      <div className="flex items-center">
        <p className="text-neutral-400 min-w-max rounded-md px-2 mr-2 grow">
          {directory.replace(home, "~")}
        </p>
        {defaultBranch !== currentBranch && (
          <div className="flex items-center">
            <p className="text-neutral-400">{defaultBranch}</p>
            <CaretRightIcon size={12} className="text-neutral-400" />
          </div>
        )}
        {currentBranch && (
          <p className="text-indigo-400 mx-1 px-2 bg-neutral-900 rounded-md">{currentBranch}</p>
        )}
      </div>

      <TabBar
        tabs={tabs}
        currentDirectory={directory}
        onTabClick={onTabClick}
        onTabRemove={onTabRemove}
      />
      <StatusBar
        currentBranch={currentBranch}
        defaultBranch={defaultBranch}
        message={statusMessage}
      />
    </div>
  );
};
