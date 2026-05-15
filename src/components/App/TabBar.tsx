import React, { useEffect, useState } from "react";
import { XIcon, TreeStructureIcon } from "@phosphor-icons/react";
import type { Tab } from "../../types/app";
import { getWorktreeContext } from "../../services/git/gitWorktreeOperations";

interface TabBarProps {
  tabs: Tab[];
  currentDirectory: string;
  portsByPath?: Record<string, { port: string }[]>;
  onTabClick: (tab: Tab) => void;
  onTabRemove: (e: React.MouseEvent<HTMLButtonElement>, tab: Tab) => void;
  onTabReorder: (tabs: Tab[]) => void;
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  currentDirectory,
  portsByPath,
  onTabClick,
  onTabRemove,
  onTabReorder,
}) => {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [worktreePaths, setWorktreePaths] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      const results = new Set<string>();
      await Promise.all(
        tabs.map(async (tab) => {
          try {
            const ctx = await getWorktreeContext(tab.path);
            if (ctx.isWorktree) results.add(tab.path);
          } catch {}
        })
      );
      if (!cancelled) setWorktreePaths(results);
    };
    check();
    return () => { cancelled = true; };
  }, [tabs]);

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDragIndex(index);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDropIndex(index);
  };

  const handleDrop = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (dragIndex === null || dragIndex === index) return;
    const reordered = [...tabs];
    const [moved] = reordered.splice(dragIndex, 1);
    reordered.splice(index, 0, moved);
    onTabReorder(reordered);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDropIndex(null);
  };

  return (
    <div
      className="flex items-center gap-0.5 flex-wrap py-1"
    >
      {tabs?.map((tab: Tab, index: number) => {
        const isActive = currentDirectory === tab.path;
        const isDragging = dragIndex === index;
        const isDropTarget = dropIndex === index && dragIndex !== index;
        return (
        <div
          key={tab.path}
          draggable
          onDragStart={(e) => handleDragStart(e, index)}
          onDragOver={(e) => handleDragOver(e, index)}
          onDrop={(e) => handleDrop(e, index)}
          onDragEnd={handleDragEnd}
          className="[-webkit-app-region:no-drag] min-w-max flex items-center justify-between gap-2 rounded-md px-1 py-0.5 cursor-pointer transition-colors"
          style={{
            background: isActive ? "var(--theme-bg-surface)" : "transparent",
            color: isActive ? "var(--theme-fg)" : "var(--theme-fg-muted)",
            fontWeight: isActive ? 600 : undefined,
            opacity: isDragging ? 0.4 : 1,
            borderLeft: isDropTarget && dragIndex !== null && dragIndex > index ? "2px solid var(--theme-accent)" : undefined,
            borderRight: isDropTarget && dragIndex !== null && dragIndex < index ? "2px solid var(--theme-accent)" : undefined,
          }}
          onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = "var(--theme-bg-hover)"; }}
          onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = "transparent"; }}
          onClick={() => onTabClick(tab)}
        >
          {portsByPath?.[tab.path]?.length ? (
            <span
              aria-label="port active"
              title={portsByPath[tab.path].map((p) => p.port).join(", ")}
              className="inline-block rounded-full flex-shrink-0"
              style={{ width: 8, height: 8, background: "#22c55e" }}
            />
          ) : null}
          {worktreePaths.has(tab.path) && (
            <TreeStructureIcon size={12} className="text-amber-400 flex-shrink-0" />
          )}
          <p>{tab.name}</p>
          {index < 9 && (
            <span
              className="text-[10px] opacity-50 ml-1"
              style={{ color: isActive ? "var(--theme-fg)" : "var(--theme-fg-muted)" }}
            >
              {"\u2318"}{index + 1}
            </span>
          )}
          <button
            onClick={(e) => onTabRemove(e, tab)}
            className="p-0.5 cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
            style={{ borderRadius: 4 }}
          >
            <XIcon size={16} style={{ color: isActive ? "var(--theme-fg)" : "var(--theme-fg-muted)" }} />
          </button>
        </div>
        );
      })}
    </div>
  );
};
