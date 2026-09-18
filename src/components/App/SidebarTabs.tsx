import React, { useEffect, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { FolderIcon, StackIcon, MagnifyingGlassIcon, TreeStructureIcon } from "@phosphor-icons/react";
import { sidebarModeAtom, cycleStepAtom, collapseTickAtom } from "../../stores/searchStore";
import { sidebarVisibleAtom } from "../../stores/editorStore";
import { settingsAtom } from "../../stores/directoryStore";
import { getRepoName } from "../../services/git/gitRepositoryOperations";

type Mode = "files" | "workspaces" | "search";

interface SidebarTabsProps {
  // Branch data lives in useGitStatus's local state, not an atom, so it has to
  // arrive as a prop from App.
  currentBranch?: string;
  isWorktree?: boolean;
}

const TABS: { mode: Mode; Icon: React.ComponentType<any>; label: string }[] = [
  { mode: "workspaces", Icon: StackIcon, label: "Workspaces" },
  { mode: "files", Icon: FolderIcon, label: "Directory" },
  { mode: "search", Icon: MagnifyingGlassIcon, label: "Search (⌘⇧F)" },
];

const CYCLE_STEPS = [0, 1, 2];

const CycleDots: React.FC<{ step: number }> = ({ step }) => (
  <span
    className="flex-shrink-0 flex items-center gap-1 rounded-full px-1.5 py-1"
    style={{ background: "var(--theme-bg-surface)" }}
  >
    {CYCLE_STEPS.map((i) => (
      <span
        key={i}
        className="w-1 h-1 rounded-full"
        style={{ background: i === step ? "var(--theme-accent)" : "var(--theme-fg-faint)" }}
      />
    ))}
  </span>
);

// The frameless window has no native title bar, so this bar doubles as the
// window drag handle ([-webkit-app-region:drag]); the buttons opt out.
export const SidebarTabs: React.FC<SidebarTabsProps> = ({ currentBranch, isWorktree }) => {
  const [mode, setMode] = useAtom(sidebarModeAtom);
  const setVisible = useSetAtom(sidebarVisibleAtom);
  const settings = useAtomValue(settingsAtom);

  const directory = settings.directory || "";

  const cycleStep = useAtomValue(cycleStepAtom);
  const collapseTick = useAtomValue(collapseTickAtom);
  const [showCycle, setShowCycle] = useState(false);
  useEffect(() => {
    if (!collapseTick) return;
    setShowCycle(true);
    const id = setTimeout(() => setShowCycle(false), 4000);
    return () => clearTimeout(id);
  }, [collapseTick]);

  // Same fetch-and-cancel shape as FileTree's header. `getRepoName` resolves a
  // worktree to its shared main repo, so this stays put while cd'ing around.
  const [repoName, setRepoName] = useState<string | null>(null);
  useEffect(() => {
    setRepoName(null);
    if (!directory) return;
    let cancelled = false;
    getRepoName(directory).then((name) => {
      if (!cancelled) setRepoName(name);
    });
    return () => {
      cancelled = true;
    };
  }, [directory]);

  return (
    <div
      data-hint-group="sidebar-chrome"
      className="[-webkit-app-region:drag] flex items-center gap-1 px-2 py-1.5"
    >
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
            className="[-webkit-app-region:no-drag] flex-shrink-0 flex items-center justify-center w-7 h-7 rounded-md cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
            style={{
              color: active ? "var(--theme-accent)" : "var(--theme-fg-muted)",
              background: active ? "var(--theme-bg-surface)" : "transparent",
            }}
          >
            <Icon size={16} weight={active ? "fill" : "regular"} />
          </button>
        );
      })}

      {(showCycle || currentBranch || repoName) && (
        <div
          className="flex items-center gap-1.5 min-w-0 overflow-hidden ml-auto text-xs"
          title={directory}
        >
          {showCycle && <CycleDots step={cycleStep} />}
          {currentBranch && (
            <>
              {isWorktree && (
                <TreeStructureIcon size={10} className="flex-shrink-0 text-amber-400" />
              )}
              <span className="truncate" style={{ color: "var(--theme-accent)" }}>
                {currentBranch}
              </span>
            </>
          )}
          {currentBranch && repoName && (
            <span className="flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }}>
              ·
            </span>
          )}
          {repoName && (
            <span className="truncate" style={{ color: "var(--theme-fg-muted)" }}>
              {repoName}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
