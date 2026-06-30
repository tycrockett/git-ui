import { useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  activeGroupAtom,
  setActiveGroupAtom,
  switchTabAtom,
  closeTabAtom,
  saveFileAtom,
  moveTabToGroupAtom,
  reorderTabAtom,
} from "../../stores/editorStore";
import type { EditorGroup as EditorGroupData } from "../../stores/editorStore";
import { FloppyDisk, X, Terminal, GearSix, Bug, FileImage, GitDiff as GitDiffIcon, ArrowClockwise, TreeStructure } from "@phosphor-icons/react";

interface EditorTabBarProps {
  // When omitted, the active group is used — that's the header placement. A
  // split pane passes its own group so each split keeps its tab bar.
  group?: EditorGroupData;
  isActive?: boolean;
  // Header renders inline; split panes render the original bar band.
  inHeader?: boolean;
}

// The editor tab bar, with the full behavior set: switch, close, save, reorder
// within a group, cross-group move, drag-to-split, and drop indicators. Hosted
// in the app header for a single editor, or per-pane when the editor is split.
export function EditorTabBar({ group: groupProp, isActive = true, inHeader = false }: EditorTabBarProps) {
  const activeGroup = useAtomValue(activeGroupAtom);
  const setActiveGroup = useSetAtom(setActiveGroupAtom);
  const switchTab = useSetAtom(switchTabAtom);
  const closeTab = useSetAtom(closeTabAtom);
  const saveFile = useSetAtom(saveFileAtom);
  const moveTab = useSetAtom(moveTabToGroupAtom);
  const reorderTab = useSetAtom(reorderTabAtom);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const tabRefs = useRef<(HTMLDivElement | null)[]>([]);

  const group = groupProp ?? activeGroup;
  if (!group || group.tabs.length === 0) return null;

  const activeTab =
    group.activeIndex >= 0 && group.activeIndex < group.tabs.length
      ? group.tabs[group.activeIndex]
      : null;
  const showSave = activeTab?.isDirty && activeTab?.mode === "file";

  const handleTabClick = (index: number) => {
    if (!isActive) setActiveGroup(group.id);
    switchTab(index);
  };

  const handleTabClose = (e: React.MouseEvent, index: number) => {
    e.stopPropagation();
    if (!isActive) setActiveGroup(group.id);
    closeTab(index);
  };

  const handleSave = () => {
    if (!isActive) setActiveGroup(group.id);
    if (activeTab) saveFile(activeTab.id);
  };

  // --- Drag-and-drop ---

  const handleDragStart = (e: React.DragEvent, index: number) => {
    e.dataTransfer.setData(
      "application/editor-tab",
      JSON.stringify({ fromGroupId: group.id, tabIndex: index, tabId: group.tabs[index].id })
    );
    e.dataTransfer.effectAllowed = "move";
  };

  const calcDropIndex = (e: React.DragEvent, tabIndex: number): number => {
    const el = tabRefs.current[tabIndex];
    if (!el) return tabIndex;
    const rect = el.getBoundingClientRect();
    const midX = rect.left + rect.width / 2;
    return e.clientX < midX ? tabIndex : tabIndex + 1;
  };

  const handleTabDragOver = (e: React.DragEvent, tabIndex: number) => {
    if (!e.dataTransfer.types.includes("application/editor-tab")) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    setDropIndex(calcDropIndex(e, tabIndex));
  };

  const handleBarDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("application/editor-tab")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dropIndex === null) {
      setDropIndex(group.tabs.length);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    const bar = e.currentTarget;
    const related = e.relatedTarget as Node | null;
    if (related && bar.contains(related)) return;
    setDropIndex(null);
  };

  const handleDrop = (e: React.DragEvent) => {
    const idx = dropIndex;
    setDropIndex(null);
    const raw = e.dataTransfer.getData("application/editor-tab");
    if (!raw) return;
    e.preventDefault();
    const { fromGroupId, tabIndex } = JSON.parse(raw) as {
      fromGroupId: string;
      tabIndex: number;
      tabId: string;
    };

    if (fromGroupId === group.id) {
      if (idx === null) return;
      let toIndex = idx;
      if (toIndex > tabIndex) toIndex--;
      if (toIndex !== tabIndex) {
        reorderTab({ groupId: group.id, fromIndex: tabIndex, toIndex });
      }
    } else {
      moveTab({ fromGroupId, tabIndex, toGroupId: group.id, insertIndex: idx ?? undefined });
    }
  };

  return (
    <div
      className={`[-webkit-app-region:no-drag] flex items-center ${inHeader ? "min-w-0" : "min-h-[26px] flex-shrink-0"}`}
      style={inHeader ? undefined : { background: "var(--theme-bg-lighter)", borderBottom: "1px solid var(--theme-border)" }}
      onDragOver={handleBarDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className={`flex items-center min-w-0 overflow-x-auto flex-nowrap relative ${inHeader ? "" : "flex-1"}`}>
        {group.tabs.map((tab, index) => {
          const isTabActive = index === group.activeIndex;
          const fileName = tab.filePath.split("/").pop() || "Untitled";
          const label =
            tab.mode === "diff"
              ? `Diff: ${fileName}`
              : tab.mode === "terminal"
                ? `Terminal: ${fileName}`
                : tab.mode === "settings"
                  ? "Settings"
                  : tab.mode === "debug"
                    ? "Debug"
                    : tab.mode === "changes"
                      ? "Changes"
                      : tab.mode === "visualize"
                        ? "Visualize"
                        : fileName;

          return (
            <div key={tab.id} className="flex items-center relative flex-shrink-0">
              {/* Drop indicator before this tab */}
              {dropIndex === index && (
                <div className="absolute left-0 top-1 bottom-1 w-0.5 z-10 rounded-full" style={{ background: "var(--theme-accent)" }} />
              )}
              <div
                ref={(el) => { tabRefs.current[index] = el; }}
                draggable
                onDragStart={(e) => handleDragStart(e, index)}
                onDragOver={(e) => handleTabDragOver(e, index)}
                onClick={() => handleTabClick(index)}
                className="relative flex items-center gap-1.5 px-3 pt-1 pb-1.5 my-0.5 mx-0.5 cursor-pointer flex-shrink-0 select-none"
                style={isTabActive ? {
                  borderRadius: 4,
                  background: inHeader ? "var(--theme-bg-surface)" : "var(--theme-bg)",
                  color: "var(--theme-fg)",
                } : {
                  borderRadius: 4,
                  background: "transparent",
                  color: "var(--theme-fg-faint)",
                }}
              >
                {isTabActive && (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 rounded-full"
                    style={{ width: "calc(100% - 6px)", height: 2, background: "var(--theme-accent)" }}
                  />
                )}
                {tab.mode === "terminal" && (
                  <Terminal size={12} className="flex-shrink-0" />
                )}
                {tab.mode === "settings" && (
                  <GearSix size={12} className="flex-shrink-0" />
                )}
                {tab.mode === "debug" && (
                  <Bug size={12} className="flex-shrink-0" />
                )}
                {tab.mode === "image" && (
                  <FileImage size={12} className="flex-shrink-0" />
                )}
                {tab.mode === "changes" && (
                  <GitDiffIcon size={12} className="flex-shrink-0" />
                )}
                {tab.mode === "visualize" && (
                  <TreeStructure size={12} className="flex-shrink-0" />
                )}
                {tab.isDirty && (
                  <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: "var(--theme-accent)" }} />
                )}
                {tab.externallyChanged && (
                  <ArrowClockwise size={12} className="flex-shrink-0" style={{ color: "#f59e0b" }} />
                )}
                <span className="text-sm truncate max-w-[120px]" title={tab.filePath}>
                  {label}
                </span>
                <button
                  onClick={(e) => handleTabClose(e, index)}
                  className="ml-1 p-0.5 cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
                  style={{ color: "var(--theme-fg-faint)", borderRadius: 4 }}
                >
                  <X size={10} />
                </button>
              </div>
              {/* Drop indicator after the last tab */}
              {dropIndex === index + 1 && index === group.tabs.length - 1 && (
                <div className="absolute right-0 top-1 bottom-1 w-0.5 z-10 rounded-full" style={{ background: "var(--theme-accent)" }} />
              )}
            </div>
          );
        })}
      </div>
      {showSave && (
        <div className="flex items-center px-2 flex-shrink-0">
          <button
            onClick={handleSave}
            className="p-1 cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg-muted)", borderRadius: 4 }}
            title="Save (Cmd+S)"
          >
            <FloppyDisk size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
