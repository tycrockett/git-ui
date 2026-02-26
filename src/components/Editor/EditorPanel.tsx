import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import { columnsStateAtom, columnWidthsAtom, splitWithTabAtom, refreshFileAtom } from "../../stores/editorStore";
import { settingsAtom } from "../../stores/directoryStore";
import { EditorGroup } from "./EditorGroup";

export function EditorPanel() {
  const [columns] = useAtom(columnsStateAtom);
  const [, splitWithTab] = useAtom(splitWithTabAtom);
  const [settings] = useAtom(settingsAtom);
  const [splitDragOver, setSplitDragOver] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Store widths as fractions keyed by group id (persisted per workspace)
  const [widths, setWidths] = useAtom(columnWidthsAtom);

  // When groups change, assign widths to new groups
  useEffect(() => {
    const count = columns.groups.length;
    if (count === 0) return;
    const containerWidth = containerRef.current?.getBoundingClientRect().width || 0;
    const defaultWidth = (settings.defaultWidth as number) || 0;

    setWidths((prev) => {
      const next: Record<string, number> = {};
      const existingIds = new Set(Object.keys(prev));
      const groupIds = columns.groups.map((g) => g.id);
      const hasNew = groupIds.some((id) => !existingIds.has(id));
      const hasRemoved = [...existingIds].some((id) => !groupIds.includes(id));

      if (hasNew && !hasRemoved && defaultWidth > 0 && containerWidth > 0) {
        // Apply defaultWidth only when the new column contains a terminal
        const newGroupId = groupIds.find((id) => !existingIds.has(id))!;
        const newGroup = columns.groups.find((g) => g.id === newGroupId);
        const isTerminal = newGroup?.tabs.some((t) => t.mode === "terminal");
        if (!isTerminal) {
          // Non-terminal split: fall through to equal widths
          const equal = 1 / count;
          for (const g of columns.groups) {
            next[g.id] = equal;
          }
          return next;
        }
        const newFrac = Math.min(defaultWidth / containerWidth, 0.9);
        const remaining = 1 - newFrac;
        const oldGroupIds = groupIds.filter((id) => existingIds.has(id));
        const oldTotal = oldGroupIds.reduce((sum, id) => sum + (prev[id] || 0), 0);
        for (const id of oldGroupIds) {
          next[id] = oldTotal > 0 ? (prev[id] / oldTotal) * remaining : remaining / oldGroupIds.length;
        }
        next[newGroupId] = newFrac;
        return next;
      }

      if (hasNew || hasRemoved) {
        // Reset to equal widths for any other add/remove scenario
        const equal = 1 / count;
        for (const g of columns.groups) {
          next[g.id] = equal;
        }
        return next;
      }

      return prev;
    });
  }, [columns.groups, settings.defaultWidth]);

  const handleDividerMouseDown = useCallback(
    (e: React.MouseEvent, leftGroupId: string, rightGroupId: string) => {
      e.preventDefault();
      const container = containerRef.current;
      if (!container) return;

      const containerRect = container.getBoundingClientRect();
      const containerWidth = containerRect.width;
      const startX = e.clientX;
      const startLeftFrac = widths[leftGroupId] || 0;
      const startRightFrac = widths[rightGroupId] || 0;
      const totalFrac = startLeftFrac + startRightFrac;
      const minFrac = 80 / containerWidth; // 80px minimum

      const onMouseMove = (ev: MouseEvent) => {
        const dx = ev.clientX - startX;
        const dFrac = dx / containerWidth;
        let newLeft = startLeftFrac + dFrac;
        let newRight = startRightFrac - dFrac;

        // Clamp
        if (newLeft < minFrac) {
          newLeft = minFrac;
          newRight = totalFrac - minFrac;
        }
        if (newRight < minFrac) {
          newRight = minFrac;
          newLeft = totalFrac - minFrac;
        }

        setWidths((prev) => ({
          ...prev,
          [leftGroupId]: newLeft,
          [rightGroupId]: newRight,
        }));
      };

      const onMouseUp = () => {
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      };

      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [widths]
  );

  const handleSplitDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("application/editor-tab")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setSplitDragOver(true);
  };

  const handleSplitDragLeave = () => {
    setSplitDragOver(false);
  };

  const handleSplitDrop = (e: React.DragEvent) => {
    setSplitDragOver(false);
    const raw = e.dataTransfer.getData("application/editor-tab");
    if (!raw) return;
    e.preventDefault();
    const { fromGroupId, tabIndex } = JSON.parse(raw) as {
      fromGroupId: string;
      tabIndex: number;
    };
    splitWithTab({ fromGroupId, tabIndex });
  };

  // --- File watching for external changes ---
  const refreshFile = useSetAtom(refreshFileAtom);

  const openFilePaths = useMemo(() => {
    const paths = new Set<string>();
    for (const group of columns.groups) {
      for (const tab of group.tabs) {
        if (tab.mode === "file" && tab.filePath) {
          paths.add(tab.filePath);
        }
      }
    }
    return paths;
  }, [columns.groups]);

  // Collect unique directories to watch
  const watchDirs = useMemo(() => {
    const dirs = new Set<string>();
    for (const fp of openFilePaths) {
      const dir = fp.substring(0, fp.lastIndexOf("/"));
      if (dir) dirs.add(dir);
    }
    return dirs;
  }, [openFilePaths]);

  useEffect(() => {
    if (watchDirs.size === 0 || !window.watch?.start) return;

    const dirs = [...watchDirs];
    const timers = new Map<string, ReturnType<typeof setTimeout>>();

    // Start watching all directories
    dirs.forEach((dir) => window.watch.start(dir));

    const unsub = window.watch.onChanged((payload) => {
      const changedPath = payload.path;
      if (!openFilePaths.has(changedPath)) return;

      // Debounce per file
      const existing = timers.get(changedPath);
      if (existing) clearTimeout(existing);
      timers.set(
        changedPath,
        setTimeout(() => {
          timers.delete(changedPath);
          refreshFile(changedPath);
        }, 200)
      );
    });

    return () => {
      unsub();
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
      dirs.forEach((dir) => window.watch.stop(dir).catch(() => {}));
    };
  }, [watchDirs, openFilePaths, refreshFile]);

  const isSplit = columns.groups.length > 1;

  return (
    <div className="flex h-full relative" ref={containerRef}>
      {columns.groups.map((group, i) => {
        const frac = widths[group.id];
        const style: React.CSSProperties = isSplit && frac
          ? { width: `${frac * 100}%`, minWidth: 80, flexShrink: 0, flexGrow: 0 }
          : { flex: 1, minWidth: 0 };

        return (
          <div key={group.id} className="flex" style={style}>
            {i > 0 && (
              <div
                className="w-1 cursor-col-resize flex-shrink-0 transition-colors"
                style={{ background: "var(--theme-border)" }}
                onMouseDown={(e) =>
                  handleDividerMouseDown(e, columns.groups[i - 1].id, group.id)
                }
              />
            )}
            <div className="flex-1 min-w-0 overflow-hidden">
              <EditorGroup
                group={group}
                isActive={group.id === columns.activeGroupId}
              />
            </div>
          </div>
        );
      })}
      {/* Split-by-drag drop zone on right edge */}
      <div
        className="flex-shrink-0 transition-all duration-150"
        style={splitDragOver ? {
          width: 32,
          background: "color-mix(in srgb, var(--theme-accent) 20%, transparent)",
          borderLeft: "2px solid var(--theme-accent)",
        } : {
          width: 8,
          background: "transparent",
        }}
        onDragOver={handleSplitDragOver}
        onDragLeave={handleSplitDragLeave}
        onDrop={handleSplitDrop}
      />
    </div>
  );
}
