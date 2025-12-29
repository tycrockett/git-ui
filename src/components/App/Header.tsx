import React from "react";
import { TabBar } from "./TabBar";
import { CommandInput } from "./CommandInput";
import { StatusBar } from "./StatusBar";

interface HeaderProps {
  directory: string;
  home: string;
  tabs: string[];
  currentBranch?: string;
  statusMessage?: string;
  cmd: string;
  loading: boolean;
  onTabClick: (tab: string) => void;
  onTabRemove: (e: React.MouseEvent<HTMLButtonElement>, tab: string) => void;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  inputRef: React.RefObject<HTMLInputElement>;
}

export const Header: React.FC<HeaderProps> = ({
  directory,
  home,
  tabs,
  currentBranch,
  statusMessage,
  cmd,
  loading,
  onTabClick,
  onTabRemove,
  onChange,
  onSubmit,
  inputRef,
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
      <CommandInput
        cmd={cmd}
        loading={loading}
        onChange={onChange}
        onSubmit={onSubmit}
        inputRef={inputRef}
      />
      <StatusBar currentBranch={currentBranch} message={statusMessage} />
    </div>
  );
};
