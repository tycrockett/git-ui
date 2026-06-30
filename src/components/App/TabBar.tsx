import React, { useEffect, useRef, useState } from "react";
import { useAtomValue } from "jotai";
import { XIcon, TreeStructureIcon, PushPinIcon, PushPinSlashIcon, BroadcastIcon } from "@phosphor-icons/react";
import type { Tab, BranchStatus } from "../../types/app";
import { getWorktreeContext } from "../../services/git/gitWorktreeOperations";
import { pinnedTabsVisibleAtom } from "../../stores/directoryStore";
import { BranchStatusIndicator } from "./BranchStatusIndicator";

const TAB_COLORS = [
  { name: "Blue", value: "#60a5fa" },
  { name: "Purple", value: "#c084fc" },
  { name: "Rose", value: "#fb7185" },
  { name: "Teal", value: "#2dd4bf" },
  { name: "Amber", value: "#fbbf24" },
];

const withAlpha = (hex: string, alpha: number): string => {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, "0");
  return `${hex}${a}`;
};

interface TabBarProps {
  tabs: Tab[];
  pinned: Tab[];
  currentDirectory: string;
  portsByPath?: Record<string, { port: string }[]>;
  onTabClick: (tab: Tab) => void;
  onTabRemove: (e: React.MouseEvent<HTMLButtonElement>, tab: Tab) => void;
  onTabReorder: (tabs: Tab[]) => void;
  onPinnedReorder: (pinned: Tab[]) => void;
  onTabColorChange: (tab: Tab, color: string | null) => void;
  onTabPinToggle: (tab: Tab) => void;
  statuses?: Record<string, BranchStatus>;
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  pinned,
  currentDirectory,
  portsByPath,
  onTabClick,
  onTabRemove,
  onTabReorder,
  onPinnedReorder,
  onTabColorChange,
  onTabPinToggle,
  statuses,
}) => {
  const showPinned = useAtomValue(pinnedTabsVisibleAtom);
  // The pinned group animates in two coordinated layers so the regular tabs
  // glide rather than jump:
  //   • pinnedWidthOpen drives the group's grid-template-columns (0fr↔1fr) so
  //     its occupied width — and thus the regular tabs after it — transitions.
  //   • each pinned tab additionally slides/fades (pinnedTabIn/Out).
  // pinnedRendered keeps them mounted through the exit; pinnedSettled flips the
  // group's overflow back to visible once open so hover tooltips aren't clipped.
  const [pinnedRendered, setPinnedRendered] = useState(showPinned);
  const [pinnedClosing, setPinnedClosing] = useState(false);
  const [pinnedWidthOpen, setPinnedWidthOpen] = useState(showPinned);
  const [pinnedSettled, setPinnedSettled] = useState(showPinned);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [worktreePaths, setWorktreePaths] = useState<Set<string>>(new Set());
  const [repoNames, setRepoNames] = useState<Record<string, string>>({});
  const [colorMenu, setColorMenu] = useState<{ x: number; y: number; tab: Tab; isPinned: boolean } | null>(null);
  const colorMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (showPinned) {
      setPinnedClosing(false);
      setPinnedRendered(true);
      setPinnedSettled(false);
      setPinnedWidthOpen(false);
      // Prime the width transition: mount collapsed, expand on the next frame.
      const raf = requestAnimationFrame(() => setPinnedWidthOpen(true));
      return () => cancelAnimationFrame(raf);
    } else if (pinnedRendered) {
      setPinnedClosing(true);
      setPinnedSettled(false);
      setPinnedWidthOpen(false);
      const t = setTimeout(() => {
        setPinnedRendered(false);
        setPinnedClosing(false);
      }, 240);
      return () => clearTimeout(t);
    }
  }, [showPinned]);

  // Pinned tabs (when shown) are numbered first, then regular tabs — matching
  // their left-to-right order and the ⌘1–9 handler.
  const pinnedCount = pinnedRendered ? pinned.length : 0;

  const handlePinnedTransitionEnd = (e: React.TransitionEvent) => {
    if (e.propertyName === "grid-template-columns" && pinnedWidthOpen) {
      setPinnedSettled(true);
    }
  };

  useEffect(() => {
    if (!colorMenu) return;
    const handler = (e: MouseEvent) => {
      if (colorMenuRef.current && !colorMenuRef.current.contains(e.target as Node)) {
        setColorMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setColorMenu(null);
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", onKey);
    };
  }, [colorMenu]);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      const results = new Set<string>();
      const names: Record<string, string> = {};
      await Promise.all(
        [...tabs, ...pinned].map(async (tab) => {
          try {
            const ctx = await getWorktreeContext(tab.path);
            if (ctx.isWorktree) results.add(tab.path);
            names[tab.path] = ctx.repoName;
          } catch {}
        })
      );
      if (!cancelled) {
        setWorktreePaths(results);
        setRepoNames(names);
      }
    };
    check();
    return () => { cancelled = true; };
  }, [tabs, pinned]);

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDragIndex(index);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDropIndex(index);
  };

  // Reorder only within a group (pinned ↔ pinned, regular ↔ regular). Indices
  // are positions in the combined visible strip; map back to the source array.
  const handleDrop = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (dragIndex === null || dragIndex === index) return;
    const dragIsPinned = dragIndex < pinnedCount;
    const dropIsPinned = index < pinnedCount;
    if (dragIsPinned !== dropIsPinned) return;
    if (dragIsPinned) {
      const reordered = [...pinned];
      const [moved] = reordered.splice(dragIndex, 1);
      reordered.splice(index, 0, moved);
      onPinnedReorder(reordered);
    } else {
      const reordered = [...tabs];
      const [moved] = reordered.splice(dragIndex - pinnedCount, 1);
      reordered.splice(index - pinnedCount, 0, moved);
      onTabReorder(reordered);
    }
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDropIndex(null);
  };

  const renderTab = (tab: Tab, index: number, isPinned: boolean) => {
    const isActive = currentDirectory === tab.path;
    const isDragging = dragIndex === index;
    const isDropTarget = dropIndex === index && dragIndex !== index;
    const dropBefore = isDropTarget && dragIndex !== null && dragIndex > index;
    const dropAfter = isDropTarget && dragIndex !== null && dragIndex < index;
    const tabColor = tab.color;
    const activeBg = tabColor ? withAlpha(tabColor, 0.18) : "var(--theme-bg-surface)";
    const inactiveColor = tabColor || "var(--theme-fg-muted)";
    const activeColor = tabColor || "var(--theme-fg)";
    const pinnedAnim = isPinned
      ? {
          animation: pinnedClosing
            ? "pinnedTabOut 0.18s ease-in forwards"
            : "pinnedTabIn 0.22s ease-out backwards",
          animationDelay: pinnedClosing ? "0s" : `${index * 30}ms`,
        }
      : undefined;
    return (
      <div
        key={tab.path}
        draggable
        onDragStart={(e) => handleDragStart(e, index)}
        onDragOver={(e) => handleDragOver(e, index)}
        onDrop={(e) => handleDrop(e, index)}
        onDragEnd={handleDragEnd}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setColorMenu({ x: e.clientX, y: e.clientY, tab, isPinned });
        }}
        className="group relative [-webkit-app-region:no-drag] min-w-max flex items-center justify-between gap-2 rounded-md px-1 py-0.5 cursor-pointer transition-colors"
        style={{
          background: isActive ? activeBg : "transparent",
          color: isActive ? activeColor : inactiveColor,
          fontWeight: isActive ? 600 : undefined,
          opacity: isDragging ? 0.4 : 1,
          ...(pinnedAnim || {}),
        }}
        onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = tabColor ? withAlpha(tabColor, 0.1) : "var(--theme-bg-hover)"; }}
        onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = "transparent"; }}
        onClick={() => onTabClick(tab)}
      >
        {(dropBefore || dropAfter) && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-1 h-4 rounded-full"
            style={{
              background: "var(--theme-accent)",
              left: dropBefore ? -3 : undefined,
              right: dropAfter ? -3 : undefined,
            }}
          />
        )}
        <BranchStatusIndicator status={statuses?.[tab.path]} />
        <p>{tab.name}</p>
        {index < 9 && (
          <span
            className="text-[10px] opacity-50 ml-1"
            style={{ color: isActive ? "var(--theme-fg)" : "var(--theme-fg-muted)" }}
          >
            {"⌘"}{index + 1}
          </span>
        )}
        {portsByPath?.[tab.path]?.length ? (
          <span
            aria-label="port active"
            title={portsByPath[tab.path].map((p) => p.port).join(", ")}
            className="inline-flex items-center flex-shrink-0"
          >
            <BroadcastIcon size={13} weight="fill" style={{ color: "#22c55e" }} />
          </span>
        ) : null}
        {(isActive || statuses?.[tab.path]?.exists === false) && (
          <button
            onClick={(e) => onTabRemove(e, tab)}
            className="p-0.5 cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
            style={{ borderRadius: 4 }}
          >
            <XIcon size={16} style={{ color: isActive ? activeColor : inactiveColor }} />
          </button>
        )}
        {repoNames[tab.path] && (
          <div
            className="pointer-events-none absolute left-1/2 top-full z-50 mt-1 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs opacity-0 group-hover:opacity-100"
            style={{
              background: "var(--theme-bg-widget)",
              border: "1px solid var(--theme-border)",
              color: "var(--theme-fg)",
              fontWeight: 400,
            }}
          >
            {worktreePaths.has(tab.path) && (
              <TreeStructureIcon size={12} className="text-amber-400 flex-shrink-0" />
            )}
            {repoNames[tab.path]}
          </div>
        )}
      </div>
    );
  };

  const dividerAnim = {
    animation: pinnedClosing
      ? "pinnedTabOut 0.18s ease-in forwards"
      : "pinnedTabIn 0.22s ease-out backwards",
    animationDelay: pinnedClosing ? "0s" : `${pinned.length * 30}ms`,
  };

  return (
    <div
      className="flex items-center gap-0.5 flex-wrap py-1"
    >
      {pinnedRendered && (
        <div
          className="grid [-webkit-app-region:no-drag]"
          style={{
            gridTemplateColumns: pinnedWidthOpen ? "1fr" : "0fr",
            transition: "grid-template-columns 0.2s ease",
          }}
          onTransitionEnd={handlePinnedTransitionEnd}
        >
          <div
            className="flex items-center gap-0.5 min-w-0"
            style={{ overflow: pinnedSettled ? "visible" : "hidden" }}
          >
            {pinned.map((tab, i) => renderTab(tab, i, true))}
            {pinned.length > 0 && (
              <div
                className="w-1 h-4 mx-1.5 flex-shrink-0 rounded-full [-webkit-app-region:no-drag]"
                style={{ background: "var(--theme-accent)", ...dividerAnim }}
              />
            )}
          </div>
        </div>
      )}
      {tabs.map((tab, j) => renderTab(tab, pinnedCount + j, false))}
      {colorMenu && (
        <div
          ref={colorMenuRef}
          className="fixed z-50 rounded-md shadow-lg py-1 dropdown-animate-in [-webkit-app-region:no-drag]"
          style={{
            left: colorMenu.x,
            top: colorMenu.y,
            background: "var(--theme-bg-widget)",
            border: "1px solid var(--theme-border)",
          }}
        >
          <button
            onClick={() => {
              onTabPinToggle(colorMenu.tab);
              setColorMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg)" }}
          >
            {colorMenu.isPinned ? (
              <PushPinSlashIcon size={14} style={{ color: "var(--theme-fg-muted)" }} className="flex-shrink-0" />
            ) : (
              <PushPinIcon size={14} style={{ color: "var(--theme-fg-muted)" }} className="flex-shrink-0" />
            )}
            <span>{colorMenu.isPinned ? "Unpin" : "Pin"}</span>
          </button>
          <div className="my-1" style={{ borderTop: "1px solid var(--theme-border)" }} />
          <div className="text-[10px] mb-1.5 px-3" style={{ color: "var(--theme-fg-faint)" }}>
            Tab color
          </div>
          <div className="flex items-center gap-1.5 px-3 pb-1">
            {TAB_COLORS.map((c) => {
              const selected = colorMenu.tab.color === c.value;
              return (
                <button
                  key={c.value}
                  onClick={() => {
                    onTabColorChange(colorMenu.tab, c.value);
                    setColorMenu(null);
                  }}
                  title={c.name}
                  className="cursor-pointer rounded-full transition-transform hover:scale-110"
                  style={{
                    width: 18,
                    height: 18,
                    background: c.value,
                    border: selected ? "2px solid var(--theme-fg)" : "2px solid transparent",
                  }}
                />
              );
            })}
            <button
              onClick={() => {
                onTabColorChange(colorMenu.tab, null);
                setColorMenu(null);
              }}
              title="Clear color"
              className="cursor-pointer rounded-full transition-transform hover:scale-110 flex items-center justify-center"
              style={{
                width: 18,
                height: 18,
                background: "transparent",
                border: "1px dashed var(--theme-fg-faint)",
                color: "var(--theme-fg-faint)",
              }}
            >
              <XIcon size={10} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
