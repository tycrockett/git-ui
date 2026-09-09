import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { XIcon, TreeStructureIcon } from "@phosphor-icons/react";
import type { Tab } from "../../types/app";
import { getWorktreeContext } from "../../services/git/gitWorktreeOperations";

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
  currentDirectory: string;
  portsByPath?: Record<string, { port: string }[]>;
  onTabClick: (tab: Tab) => void;
  onTabRemove: (e: React.MouseEvent<HTMLButtonElement>, tab: Tab) => void;
  onTabReorder: (tabs: Tab[]) => void;
  onTabColorChange: (paths: string[], color: string | null) => void;
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  currentDirectory,
  portsByPath,
  onTabClick,
  onTabRemove,
  onTabReorder,
  onTabColorChange,
}) => {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [worktreePaths, setWorktreePaths] = useState<Set<string>>(new Set());
  const [colorMenu, setColorMenu] = useState<{ x: number; y: number; tab: Tab } | null>(null);
  const colorMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!colorMenu) return;
    const handler = (e: MouseEvent) => {
      console.log("[tabcolor] document mousedown", { target: e.target, insidePopup: colorMenuRef.current?.contains(e.target as Node) });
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
        const tabColor = tab.color;
        const activeBg = tabColor ? withAlpha(tabColor, 0.18) : "var(--theme-bg-surface)";
        const inactiveColor = tabColor || "var(--theme-fg-muted)";
        const activeColor = tabColor || "var(--theme-fg)";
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
            console.log("[tabcolor] onContextMenu open", { x: e.clientX, y: e.clientY, tab: tab.path });
            setColorMenu({ x: e.clientX, y: e.clientY, tab });
          }}
          className="[-webkit-app-region:no-drag] min-w-max flex items-center justify-between gap-2 rounded-md px-1 py-0.5 cursor-pointer transition-colors"
          style={{
            background: isActive ? activeBg : "transparent",
            color: isActive ? activeColor : inactiveColor,
            fontWeight: isActive ? 600 : undefined,
            opacity: isDragging ? 0.4 : 1,
            borderLeft: isDropTarget && dragIndex !== null && dragIndex > index ? "2px solid var(--theme-accent)" : undefined,
            borderRight: isDropTarget && dragIndex !== null && dragIndex < index ? "2px solid var(--theme-accent)" : undefined,
          }}
          onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = tabColor ? withAlpha(tabColor, 0.1) : "var(--theme-bg-hover)"; }}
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
            <XIcon size={16} style={{ color: isActive ? activeColor : inactiveColor }} />
          </button>
        </div>
        );
      })}
      {colorMenu && createPortal(
        <div
          ref={colorMenuRef}
          className="[-webkit-app-region:no-drag] fixed z-50 rounded-md shadow-lg p-2 dropdown-animate-in"
          style={{
            left: colorMenu.x,
            top: colorMenu.y,
            background: "var(--theme-bg-widget)",
            border: "1px solid var(--theme-border)",
          }}
        >
          <div className="text-[10px] mb-1.5 px-1" style={{ color: "var(--theme-fg-faint)" }}>
            Tab color
          </div>
          <div className="flex items-center gap-1.5">
            {TAB_COLORS.map((c) => {
              const selected = colorMenu.tab.color === c.value;
              return (
                <button
                  key={c.value}
                  onMouseDown={() => console.log("[tabcolor] swatch mousedown", c.value)}
                  onClick={() => {
                    console.log("[tabcolor] swatch click -> apply", c.value);
                    onTabColorChange([colorMenu.tab.path], c.value);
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
                onTabColorChange([colorMenu.tab.path], null);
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
        </div>,
        document.body
      )}
    </div>
  );
};
