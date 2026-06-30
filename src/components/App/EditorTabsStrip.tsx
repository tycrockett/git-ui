import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Terminal, GearSix, Bug, FileImage, GitDiff as GitDiffIcon, ArrowClockwise, TreeStructure } from "@phosphor-icons/react";
import { activeGroupAtom, switchTabAtom } from "../../stores/editorStore";
import type { Tab } from "../../stores/editorStore";

// Mirror EditorGroup's tab labels so the header strip reads identically.
const tabLabel = (tab: Tab): string => {
  const fileName = tab.filePath.split("/").pop() || "Untitled";
  switch (tab.mode) {
    case "diff": return `Diff: ${fileName}`;
    case "terminal": return `Terminal: ${fileName}`;
    case "settings": return "Settings";
    case "debug": return "Debug";
    case "changes": return "Changes";
    case "visualize": return "Visualize";
    default: return fileName;
  }
};

const TabIcon: React.FC<{ mode: Tab["mode"] }> = ({ mode }) => {
  switch (mode) {
    case "terminal": return <Terminal size={12} className="flex-shrink-0" />;
    case "settings": return <GearSix size={12} className="flex-shrink-0" />;
    case "debug": return <Bug size={12} className="flex-shrink-0" />;
    case "image": return <FileImage size={12} className="flex-shrink-0" />;
    case "changes": return <GitDiffIcon size={12} className="flex-shrink-0" />;
    case "visualize": return <TreeStructure size={12} className="flex-shrink-0" />;
    default: return null;
  }
};

// The active editor group's open tabs, mirrored into the header so they're
// reachable from the top bar. Clicking a chip focuses that tab.
export const EditorTabsStrip: React.FC = () => {
  const group = useAtomValue(activeGroupAtom);
  const switchTab = useSetAtom(switchTabAtom);

  if (!group || group.tabs.length === 0) return null;

  return (
    <div className="[-webkit-app-region:no-drag] flex items-center gap-0.5 min-w-0 overflow-x-auto">
      {group.tabs.map((tab, index) => {
        const isActive = index === group.activeIndex;
        return (
          <button
            key={tab.id}
            onClick={() => switchTab(index)}
            title={tab.filePath}
            className="flex items-center gap-1 rounded-md px-2 py-0.5 text-xs cursor-pointer transition-colors flex-shrink-0 max-w-[160px]"
            style={{
              background: isActive ? "var(--theme-bg-surface)" : "transparent",
              color: isActive ? "var(--theme-fg)" : "var(--theme-fg-muted)",
              fontWeight: isActive ? 600 : undefined,
            }}
            onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = "var(--theme-bg-hover)"; }}
            onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = "transparent"; }}
          >
            <TabIcon mode={tab.mode} />
            {tab.isDirty && (
              <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: "var(--theme-accent)" }} />
            )}
            {tab.externallyChanged && (
              <ArrowClockwise size={12} className="flex-shrink-0" style={{ color: "#f59e0b" }} />
            )}
            <span className="truncate min-w-0">{tabLabel(tab)}</span>
          </button>
        );
      })}
    </div>
  );
};
