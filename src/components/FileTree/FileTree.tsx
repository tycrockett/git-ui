import { useEffect, useRef, useState, useCallback } from "react";
import { useAtom } from "jotai";
import { settingsAtom } from "../../stores/directoryStore";
import {
  treeStateAtom,
  fetchChildrenAtom,
  refreshExpandedAtom,
} from "../../stores/fileTreeStore";
import { toggleSearchPanelAtom } from "../../stores/searchStore";
import { useDirectoryWatch } from "../../common/useDirectoryWatch";
import { TreeNode } from "./TreeNode";
import { ContextMenu, type MenuState } from "./ContextMenu";

export function FileTree() {
  const [settings] = useAtom(settingsAtom);
  const [treeState] = useAtom(treeStateAtom);
  const [, fetchChildren] = useAtom(fetchChildrenAtom);
  const [, toggleSearch] = useAtom(toggleSearchPanelAtom);
  const [, refreshExpanded] = useAtom(refreshExpandedAtom);
  const [menuState, setMenuState] = useState<MenuState>(null);
  const prevDir = useRef<string>("");
  const [stagger, setStagger] = useState(true);

  const directory = settings.directory;

  useEffect(() => {
    if (!directory) return;
    if (directory === prevDir.current) return;
    prevDir.current = directory;
    setStagger(true);
    // Don't reset tree state — cached entries from previous directories are
    // preserved so expanded folders persist when switching back.
    fetchChildren(directory);
  }, [directory, fetchChildren]);

  const root = treeState[directory];
  const children = root?.children;

  // Clear stagger flag after the entrance animation window
  const count = children?.length ?? 0;
  const staggerDelay = count > 30 ? 12 : count > 15 ? 16 : 20;
  const staggerCap = Math.min(count, count > 30 ? 30 : 20);
  const staggerWindow = staggerCap * staggerDelay + 250;

  useEffect(() => {
    if (!stagger) return;
    const timer = setTimeout(() => setStagger(false), staggerWindow);
    return () => clearTimeout(timer);
  }, [stagger, staggerWindow]);

  useDirectoryWatch(directory, () => refreshExpanded(), 500);

  const handleContextMenu = useCallback((e: React.MouseEvent, path: string, isDirectory: boolean) => {
    setMenuState({ x: e.clientX, y: e.clientY, path, isDirectory });
  }, []);
  const displayPath = directory.replace(/^\/Users\/[^/]+/, "~");

  if (!directory) return null;

  return (
    <div className="flex flex-col h-full">
      <div className="px-2 py-1.5 flex items-center justify-between gap-2">
        <span
          className="text-[10px] uppercase tracking-wider font-medium truncate"
          style={{ color: "var(--theme-fg-faint)", direction: "rtl" }}
          title={directory}
        >
          <bdo dir="ltr">{displayPath}</bdo>
        </span>
        <button
          onClick={() => toggleSearch()}
          className="cursor-pointer p-0.5 transition-colors hover:bg-[var(--theme-bg-hover)]"
          style={{ color: "var(--theme-fg-faint)", borderRadius: 4 }}
          title="Search files (Cmd+Shift+F)"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {root?.loading && !children ? (
          <div className="px-3 py-1 text-xs" style={{ color: "var(--theme-fg-faint)" }}>Loading...</div>
        ) : children ? (
          <>
            {children.map((child, i) => (
              <div
                key={child.name}
                style={stagger ? {
                  animation: `treeNodeIn 0.2s ease-out both`,
                  animationDelay: `${Math.min(i, staggerCap) * staggerDelay}ms`,
                } : undefined}
              >
                <TreeNode
                  name={child.name}
                  path={`${directory}/${child.name}`}
                  isDirectory={child.isDirectory}
                  isIgnored={child.isIgnored}
                  isSymlink={child.isSymlink}
                  depth={0}
                  onContextMenu={handleContextMenu}
                />
              </div>
            ))}
            <div className="h-24" />
          </>
        ) : null}
      </div>
      <ContextMenu menu={menuState} onClose={() => setMenuState(null)} />
    </div>
  );
}
