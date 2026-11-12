import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import { columnsStateAtom, columnWidthsAtom, splitWithTabAtom, refreshFileAtom } from "../../stores/editorStore";
import { EditorGroup } from "./EditorGroup";

export function EditorPanel() {
  const [columns] = useAtom(columnsStateAtom);
  const [, splitWithTab] = useAtom(splitWithTabAtom);
  const [splitDragOver, setSplitDragOver] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Store widths as fractions keyed by group id (persisted per workspace)
  const [widths, setWidths] = useAtom(columnWidthsAtom);

  // When groups change, assign equal fractions to new groups
  // (skips if split atom already set widths, e.g. terminal defaultWidth)
  useEffect(() => {
    const count = columns.groups.length;
    if (count === 0) return;
    setWidths((prev) => {
      const next: Record<string, number> = {};
      const existingIds = new Set(Object.keys(prev));
      const groupIds = columns.groups.map((g) => g.id);
      const hasNew = groupIds.some((id) => !existingIds.has(id));
      const hasRemoved = [...existingIds].some((id) => !groupIds.includes(id));

      if (hasNew || hasRemoved) {
        // Reset to equal widths when groups are added/removed
        const equal = 1 / count;
        for (const g of columns.groups) {
          next[g.id] = equal;
        }
        return next;
      }
      return prev;
    });
  }, [columns.groups]);

  const handleDividerMouseDown = useCallback(
    (e: React.MouseEvent, leftGroupId: string, rightGroupId: string) => {
      e.preventDefault();
      const container = containerRef.current;
      if (!container) return;

      const containerRect = container.getBoundingClientRect();
      const containerWidth = containerRect.width;

      // Normalize any pixel (negative) widths to fractions before dragging
      const normalized: Record<string, number> = {};
      for (const [id, v] of Object.entries(widths)) {
        normalized[id] = v < 0 ? Math.abs(v) / containerWidth : v;
      }
      const total = Object.values(normalized).reduce((s, v) => s + v, 0);
      if (total > 0) {
        for (const id of Object.keys(normalized)) {
          normalized[id] /= total;
        }
      }
      setWidths(normalized);

      const startX = e.clientX;
      const startLeftFrac = normalized[leftGroupId] || 0;
      const startRightFrac = normalized[rightGroupId] || 0;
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
        document.body.classList.remove("dragging");
      };

      document.body.style.cursor = "col-resize";
      document.body.classList.add("dragging");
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

  // Keyed on paths, not groups: groups changes every keystroke, and each re-run re-walks every watched tree on Linux.
  const openFileKey = columns.groups
    .flatMap((g) => g.tabs)
    .filter((t) => t.mode === "file" && t.filePath)
    .map((t) => t.filePath)
    .join("\n");
  const openFilePaths = useMemo(() => new Set(openFileKey ? openFileKey.split("\n") : []), [openFileKey]);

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

  // Single bar measured off the active group's DOM box so it slides between columns
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null);
  const [hasFocus, setHasFocus] = useState(false);
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => {
      const el = container.querySelector<HTMLElement>(
        `[data-editor-group="${CSS.escape(columns.activeGroupId)}"]`
      );
      const next = el ? { left: el.offsetLeft, width: el.offsetWidth } : null;
      setBar((prev) => (prev?.left === next?.left && prev?.width === next?.width ? prev : next));
    };
    measure();
    // Observe the active group too — flex reflow can resize it without the
    // container changing size, which `widths` in the deps would never catch.
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    const active = container.querySelector<HTMLElement>(
      `[data-editor-group="${CSS.escape(columns.activeGroupId)}"]`
    );
    if (active) ro.observe(active);
    return () => ro.disconnect();
  }, [columns.activeGroupId, columns.groups.length, widths]);

  const isSplit = columns.groups.length > 1;
  const hasPixelWidths = isSplit && Object.values(widths).some((v) => v < 0);

  return (
    <div
      className="flex h-full relative"
      ref={containerRef}
      onFocus={() => setHasFocus(true)}
      onBlur={(e) => setHasFocus(e.currentTarget.contains(e.relatedTarget as Node))}
    >
      {columns.groups.map((group, i) => {
        const frac = widths[group.id];
        let style: React.CSSProperties;
        if (isSplit && frac !== undefined && frac < 0) {
          // Negative = pixel width (from terminal defaultWidth)
          style = { width: Math.abs(frac), minWidth: 80, flexShrink: 0, flexGrow: 0 };
        } else if (isSplit && frac && !hasPixelWidths) {
          // Fraction-based width (normal splits, post-drag)
          style = { width: `${frac * 100}%`, minWidth: 80, flexShrink: 0, flexGrow: 0 };
        } else {
          // flex: 1 fills remaining space (alongside pixel-width columns, or single group)
          style = { flex: 1, minWidth: 0 };
        }

        return (
          <div key={group.id} className="flex" style={style}>
            {i > 0 && (
              <div
                className="group w-1 -mx-0.5 z-10 cursor-col-resize flex-shrink-0"
                onMouseDown={(e) =>
                  handleDividerMouseDown(e, columns.groups[i - 1].id, group.id)
                }
              >
                <div
                  className="h-full w-px mx-auto opacity-0 group-hover:opacity-100 transition-opacity"
                  style={{ background: "var(--theme-border)" }}
                />
              </div>
            )}
            <div className="flex-1 min-w-0 overflow-hidden">
              <EditorGroup
                group={group}
                isActive={group.id === columns.activeGroupId}
                joinsLeft={i > 0}
                isLast={i === columns.groups.length - 1}
              />
            </div>
          </div>
        );
      })}
      {bar && (
        // Centered under the active group and inside EditorGroup's 8px bottom gap (2px above/below); capped so wide columns don't get a full-width stripe.
        <div
          className="absolute bottom-0.5 h-1 rounded-full pointer-events-none transition-all duration-150 ease-out"
          style={{
            left: bar.left + (bar.width - Math.min(bar.width, 250)) / 2,
            width: Math.min(bar.width, 250),
            // Fixed, not --theme-info: themes without editorInfo.foreground fall back to the gutter's modified color (yellow in Atom One Dark).
            background: "#3b82f6",
            opacity: hasFocus ? 1 : 0,
          }}
        />
      )}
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
