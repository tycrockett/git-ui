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

// Must outlast the longest of the converge animations in index.css (0.7s).
const CONVERGE_MS = 700;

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
  const wasSameRef = useRef(sameName);
  useEffect(() => {
    const wasSame = wasSameRef.current;
    wasSameRef.current = sameName;
    if (!sameName || wasSame) return;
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
                className={`truncate ${sameName ? "font-medium" : ""} ${converging ? "name-converge-in" : ""}`}
                style={{ color: "var(--theme-accent)" }}
              >
                {currentBranch}
              </span>
            </>
          )}
          {(!sameName || converging) && (
            <>
              {currentBranch && (
                <span className="relative flex-shrink-0 flex items-center justify-center">
                  <span
                    className={converging ? "name-separator-pop" : ""}
                    style={{ color: "var(--theme-fg-faint)" }}
                  >
                    ·
                  </span>
                  {converging && <span className="name-starburst" aria-hidden="true" />}
                </span>
              )}
              <span
                className={`truncate ${converging ? "name-converge-out" : ""}`}
                style={{ color: "var(--theme-fg-muted)" }}
              >
                {dirName}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
};
