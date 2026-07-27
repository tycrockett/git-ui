import React, { useEffect, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { FolderIcon, StackIcon, MagnifyingGlassIcon, TreeStructureIcon } from "@phosphor-icons/react";
import { sidebarModeAtom } from "../../stores/searchStore";
import { sidebarVisibleAtom } from "../../stores/editorStore";
import { settingsAtom } from "../../stores/directoryStore";

type Mode = "files" | "workspaces" | "search";

interface SidebarTabsProps {
  // Branch data lives in useGitStatus's local state, not an atom, so it has to
  // arrive as a prop from App.
  currentBranch?: string;
  isWorktree?: boolean;
}

// Must outlast the longest converge animation in index.css — the starburst ends
// at 0.42s delay + 0.4s duration.
const CONVERGE_MS = 850;

const TABS: { mode: Mode; Icon: React.ComponentType<any>; label: string }[] = [
  { mode: "workspaces", Icon: StackIcon, label: "Workspaces" },
  { mode: "files", Icon: FolderIcon, label: "Directory" },
  { mode: "search", Icon: MagnifyingGlassIcon, label: "Search (⌘⇧F)" },
];

// The frameless window has no native title bar, so this bar doubles as the
// window drag handle ([-webkit-app-region:drag]); the buttons opt out.
export const SidebarTabs: React.FC<SidebarTabsProps> = ({ currentBranch, isWorktree }) => {
  const [mode, setMode] = useAtom(sidebarModeAtom);
  const setVisible = useSetAtom(sidebarVisibleAtom);
  const settings = useAtomValue(settingsAtom);

  const directory = settings.directory || "";
  // filter(Boolean) because `cd src/` stores a trailing slash verbatim, and a
  // bare .pop() would then render the whole absolute path as the "name".
  const dirName = directory.split("/").filter(Boolean).pop() || directory;
  // Worktree dirs are usually named after their branch, so showing both is noise.
  const sameName = !!currentBranch && currentBranch === dirName;

  // Branch data lags the directory switch, so a click into a matching directory
  // renders `oldBranch · newDir` first and only then collapses. Catch that
  // false→true edge and hold both names long enough to animate them together.
  const [converging, setConverging] = useState(false);
  const [travel, setTravel] = useState(0);
  const wasSameRef = useRef(sameName);
  const branchRef = useRef<HTMLSpanElement>(null);
  const dirRef = useRef<HTMLSpanElement>(null);
  const travelRef = useRef(0);

  // Keep the branch→directory gap measured while both are on screen. By the time
  // the edge fires the directory is already unmounting, so it can't be measured
  // then — and the distance has to be exact or the branch visibly snaps when the
  // collapsed layout takes over.
  useEffect(() => {
    if (sameName) return;
    const branch = branchRef.current;
    const dir = dirRef.current;
    if (!branch || !dir) return;
    travelRef.current =
      dir.getBoundingClientRect().left - branch.getBoundingClientRect().left;
  }, [sameName, currentBranch, dirName]);

  useEffect(() => {
    const wasSame = wasSameRef.current;
    wasSameRef.current = sameName;
    if (!sameName || wasSame) return;
    setTravel(travelRef.current);
    setConverging(true);
    const timer = setTimeout(() => setConverging(false), CONVERGE_MS);
    return () => clearTimeout(timer);
  }, [sameName]);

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

      {dirName && (
        // No overflow-hidden on the wrapper: each span truncates itself, and
        // clipping here would cut off the starburst, which is taller than the row.
        <div
          className="flex items-center gap-1.5 min-w-0 ml-auto text-xs"
          title={directory}
        >
          {currentBranch && (
            <>
              {isWorktree && (
                <TreeStructureIcon size={10} className="flex-shrink-0 text-amber-400" />
              )}
              <span
                ref={branchRef}
                // font-medium only once it has landed: during travel the two
                // strings are identical, so equal widths keep the handoff exact.
                className={`truncate ${sameName && !converging ? "font-medium" : ""} ${
                  converging ? "name-travel" : ""
                }`}
                style={
                  {
                    color: "var(--theme-accent)",
                    "--name-travel": `${travel}px`,
                  } as React.CSSProperties
                }
              >
                {currentBranch}
              </span>
            </>
          )}
          {(!sameName || converging) && (
            <>
              {currentBranch && (
                <span
                  className={`flex-shrink-0 ${converging ? "name-separator-out" : ""}`}
                  style={{ color: "var(--theme-fg-faint)" }}
                >
                  ·
                </span>
              )}
              <span className="relative flex items-center min-w-0">
                <span
                  ref={dirRef}
                  className={`truncate ${converging ? "name-absorb-out" : ""}`}
                  style={{ color: "var(--theme-fg-muted)" }}
                >
                  {dirName}
                </span>
                {converging && <span className="name-starburst" aria-hidden="true" />}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
};
