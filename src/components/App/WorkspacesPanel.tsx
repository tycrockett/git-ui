import React, { useEffect, useRef, useState } from "react";
import { useAtom, useAtomValue } from "jotai";
import { XIcon, TreeStructureIcon, PushPinIcon, PushPinSlashIcon, TerminalIcon, GlobeIcon, CaretRightIcon, EyeSlashIcon, SkullIcon } from "@phosphor-icons/react";
import type { Tab, BranchStatus } from "../../types/app";
import { getWorktreeContext } from "../../services/git/gitWorktreeOperations";
import { getRepoName } from "../../services/git/gitRepositoryOperations";
import { terminalsByWorkspaceAtom, webTabsByWorkspaceAtom, terminalStatusAtom, termBg, type WorkspaceTerminal, type WorkspaceWeb, type TermStatus } from "../../stores/editorStore";
import { webTabLabel } from "../Editor/EditorGroup";
import { pinnedCollapsedAtom } from "../../stores/searchStore";
import { BranchStatusIndicator } from "./BranchStatusIndicator";
import { OrphanedWorkspaces, type OrphanedWorkspace } from "./OrphanedWorkspaces";
import { formatAge } from "../../utils/timeUtils";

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

// A chip row (terminal or webview) is "enter" from mount until it's flipped open
// on the next frame, "shown" at rest, and "exit" once its tab disappears from the
// derived list — exiting rows stay mounted so their height can collapse before
// they unmount. Uses the same grid 0fr↔1fr trick as the pinned section.
type TermPhase = "enter" | "shown" | "exit";
type Chip = WorkspaceTerminal | WorkspaceWeb;
interface AnimChip { chip: Chip; phase: TermPhase; }

const AnimatedChipList: React.FC<{
  chips: Chip[];
  renderChip: (chip: Chip, i: number) => React.ReactNode;
}> = ({ chips, renderChip }) => {
  // Seed pre-existing chips as "shown" so nothing animates on first mount
  // (e.g. switching the sidebar to workspaces, or app resume).
  const [items, setItems] = useState<AnimChip[]>(() => chips.map((chip) => ({ chip, phase: "shown" })));

  // Reconcile the incoming chip list against what's displayed. Keyed on the tab-id
  // signature, not the array ref, so status-poll re-renders don't refire and a
  // workspace switch that yields the same tabs animates nothing.
  // Clip row overflow only while rows are collapsing/expanding. At rest the
  // Claude pulse's box-shadow has to spill past the row, which overflow-hidden
  // would crop to only the right (same brief-arming idea as the pinned section).
  const [animating, setAnimating] = useState(false);
  const mounted = useRef(false);

  const sig = chips.map((c) => c.id).join("|");
  useEffect(() => {
    setItems((prev) => {
      const incoming = new Map(chips.map((c) => [c.id, c]));
      const prevIds = new Set(prev.map((it) => it.chip.id));
      const next: AnimChip[] = prev.map((it) =>
        incoming.has(it.chip.id)
          ? { chip: incoming.get(it.chip.id)!, phase: it.phase === "exit" ? "enter" : it.phase }
          : { chip: it.chip, phase: "exit" }
      );
      for (const c of chips) {
        if (!prevIds.has(c.id)) next.push({ chip: c, phase: "enter" });
      }
      return next;
    });
    if (!mounted.current) { mounted.current = true; return; }
    setAnimating(true);
    const id = setTimeout(() => setAnimating(false), 250);
    return () => clearTimeout(id);
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  // Flip freshly-entered rows open one frame after they mount at 0fr, so the
  // 0fr→1fr transition actually runs.
  useEffect(() => {
    if (!items.some((it) => it.phase === "enter")) return;
    const id = requestAnimationFrame(() =>
      setItems((prev) => prev.map((it) => (it.phase === "enter" ? { ...it, phase: "shown" } : it)))
    );
    return () => cancelAnimationFrame(id);
  }, [items]);

  // onTransitionEnd below is the fast path, but a row can exit without any
  // transition to end — flipped to "exit" before it ever opened, it goes 0fr→0fr
  // and fires nothing. It would then stay mounted *and visible*, since overflow
  // is only clipped while animating. Sweep leftovers once the 200ms is up.
  useEffect(() => {
    if (!items.some((it) => it.phase === "exit")) return;
    const id = setTimeout(() => setItems((prev) => prev.filter((it) => it.phase !== "exit")), 300);
    return () => clearTimeout(id);
  }, [items]);

  if (items.length === 0) return null;

  // Outer collapse tracks whether any row is live, so the padding collapses in
  // sync with the last row's exit instead of popping after it.
  const hasLive = items.some((it) => it.phase !== "exit");
  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows] duration-200 ease-out"
      style={{ gridTemplateRows: hasLive ? "1fr" : "0fr" }}
    >
      <div className={animating ? "overflow-hidden" : ""}>
        <div className="flex flex-col gap-0.5 pl-2 pr-2 pt-0.5 pb-1.5">
          {items.map((it, i) => (
            <div
              key={it.chip.id}
              className="grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows] duration-200 ease-out"
              style={{ gridTemplateRows: it.phase === "shown" ? "1fr" : "0fr" }}
              onTransitionEnd={(e) => {
                if (e.propertyName === "grid-template-rows" && it.phase === "exit") {
                  setItems((prev) => prev.filter((p) => p.chip.id !== it.chip.id));
                }
              }}
            >
              <div className={animating ? "overflow-hidden" : ""}>{renderChip(it.chip, i)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

interface WorkspacesPanelProps {
  tabs: Tab[];
  pinned: Tab[];
  currentDirectory: string;
  portsByPath?: Record<string, { port: string }[]>;
  onClosePort?: (port: string) => void | Promise<void>;
  onTabClick: (tab: Tab) => void;
  onTabRemove: (e: React.MouseEvent<HTMLButtonElement>, tab: Tab) => void;
  onTabReorder: (tabs: Tab[]) => void;
  onPinnedReorder: (pinned: Tab[]) => void;
  onTabColorChange: (tab: Tab, color: string | null) => void;
  onTabPinToggle: (tab: Tab) => void;
  onTabHide: (tab: Tab) => void;
  onTerminalClick?: (workspacePath: string, sessionId: string, cwd: string) => void;
  statuses?: Record<string, BranchStatus>;
  orphanedWorkspaces: OrphanedWorkspace[];
  onOpenOrphan: (path: string, name: string) => void;
  onCloseOrphan: (path: string, name: string) => void;
}

export const WorkspacesPanel: React.FC<WorkspacesPanelProps> = ({
  tabs,
  pinned,
  currentDirectory,
  portsByPath,
  onClosePort,
  onTabClick,
  onTabRemove,
  onTabReorder,
  onPinnedReorder,
  onTabColorChange,
  onTabPinToggle,
  onTabHide,
  onTerminalClick,
  statuses,
  orphanedWorkspaces,
  onOpenOrphan,
  onCloseOrphan,
}) => {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [worktreePaths, setWorktreePaths] = useState<Set<string>>(new Set());
  const [repoNames, setRepoNames] = useState<Record<string, string>>({});
  const [createdAt, setCreatedAt] = useState<Record<string, number>>({});
  const [colorMenu, setColorMenu] = useState<{ x: number; y: number; tab: Tab; isPinned: boolean } | null>(null);
  const colorMenuRef = useRef<HTMLDivElement>(null);
  const [portMenu, setPortMenu] = useState<{ x: number; y: number; ports: string[] } | null>(null);
  const portMenuRef = useRef<HTMLDivElement>(null);
  const [pinnedCollapsed, setPinnedCollapsed] = useAtom(pinnedCollapsedAtom);

  // The grid-rows transition below is only meant to animate the collapse toggle.
  // Left on permanently it also animates incidental height changes (switching
  // tabs momentarily scrambles terminal counts, add/remove a terminal), so only
  // arm it briefly around an actual pinnedCollapsed change.
  const [animatePinned, setAnimatePinned] = useState(false);
  const pinnedMounted = useRef(false);
  useEffect(() => {
    if (!pinnedMounted.current) { pinnedMounted.current = true; return; }
    setAnimatePinned(true);
    const id = setTimeout(() => setAnimatePinned(false), 250);
    return () => clearTimeout(id);
  }, [pinnedCollapsed]);

  const terminalsByWs = useAtomValue(terminalsByWorkspaceAtom);
  const webTabsByWs = useAtomValue(webTabsByWorkspaceAtom);
  const termStatus = useAtomValue(terminalStatusAtom);

  // Pinned dirs are numbered first, then regular tabs — matching the ⌘1–9 handler.
  // When pinned are collapsed (hidden) they drop out of the numbering, so regular
  // tabs start at ⌘1 to stay in sync with the handler.
  const pinnedCount = pinned.length;

  // Aggregate terminal state across pinned workspaces, for the indicator shown
  // on the collapsed "Pinned" button. Priority: claude > working > idle.
  const pinnedTerms = pinned.flatMap((p) => terminalsByWs[p.path] ?? []);
  const pinnedTermStatus: TermStatus | null =
    pinnedTerms.length === 0
      ? null
      : pinnedTerms.some((t) => termStatus[t.sessionId]?.status === "claude")
        ? "claude"
        : pinnedTerms.some((t) => termStatus[t.sessionId]?.status === "working")
          ? "working"
          : "idle";
  const pinnedNeedsInput = pinnedTerms.some((t) => termStatus[t.sessionId]?.needsInput);

  useEffect(() => {
    if (!colorMenu && !portMenu) return;
    const handler = (e: MouseEvent) => {
      if (colorMenuRef.current && !colorMenuRef.current.contains(e.target as Node)) {
        setColorMenu(null);
      }
      if (portMenuRef.current && !portMenuRef.current.contains(e.target as Node)) {
        setPortMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setColorMenu(null);
        setPortMenu(null);
      }
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", onKey);
    };
  }, [colorMenu, portMenu]);

  // One pass per tab set for the worktree marker, the repo name and the created
  // date. Uses getRepoName rather than getWorktreeContext's own `repoName`, which
  // is the tab path's basename and so reports a subdirectory tab as its own repo;
  // this also keeps the name identical to the one SidebarTabs shows.
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      const results = new Set<string>();
      const names: Record<string, string> = {};
      const born: Record<string, number> = {};
      await Promise.all(
        [...tabs, ...pinned].map(async (tab) => {
          const [ctx, repo, stat] = await Promise.all([
            getWorktreeContext(tab.path).catch(() => null),
            getRepoName(tab.path),
            window.file.stat(tab.path),
          ]);
          if (ctx?.isWorktree) results.add(tab.path);
          if (repo) names[tab.path] = repo;
          // birthtime isn't populated on every filesystem; mtime is the fallback.
          const created = stat.birthtimeMs || stat.mtimeMs || 0;
          if (created) born[tab.path] = created;
        })
      );
      if (!cancelled) {
        setWorktreePaths(results);
        setRepoNames(names);
        setCreatedAt(born);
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
  // are positions in the combined list; map back to the source array.
  const handleDrop = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (dragIndex === null || dragIndex === index) return;
    // When pinned is collapsed its rows are height-0 (not grabbable) and regular
    // tabs are numbered from 0, so every drag here is a regular-tab reorder.
    if (pinnedCollapsed) {
      const reordered = [...tabs];
      const [moved] = reordered.splice(dragIndex, 1);
      reordered.splice(index, 0, moved);
      onTabReorder(reordered);
      return;
    }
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

  const renderRow = (tab: Tab, index: number, isPinned: boolean) => {
    const isActive = currentDirectory === tab.path;
    // lsof lists IPv4 and IPv6 rows separately, so the same port shows up twice.
    const portNums = [...new Set((portsByPath?.[tab.path] ?? []).map((p) => p.port.replace(/^:/, "")))];
    const isGone = statuses?.[tab.path]?.exists === false;
    const isWorktree = worktreePaths.has(tab.path);
    const tabColor = tab.color;
    const inactiveColor = tabColor || "var(--theme-fg-muted)";
    const activeColor = tabColor || "var(--theme-fg)";
    const showClose = isActive || isGone;
    const repoName = repoNames[tab.path];
    const created = createdAt[tab.path];
    return (
      <>
        {/* Unconditional: the controls live here, so it can't be gated on the
            metadata text the way the old standalone line was. */}
        <div className="relative flex items-center gap-2 pl-2 pr-1">
          <span
            className="truncate min-w-0 text-[10px]"
            style={{ color: "var(--theme-fg-faint)", fontWeight: 400 }}
            title={created ? `Created ${new Date(created).toLocaleString()}` : undefined}
          >
            {[repoName, created && formatAge(Date.now() - created)].filter(Boolean).join(" · ")}
          </span>
          <span className="flex-1" />
          {portNums.length > 0 && (
            <button
              data-hint-group="row-controls"
              onClick={(e) => {
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                setPortMenu({ x: r.left, y: r.bottom + 4, ports: portNums });
              }}
              title={portNums.length > 1 ? `Ports ${portNums.join(", ")}` : undefined}
              className="flex-shrink-0 flex items-center gap-1 rounded-full pl-1 pr-1.5 py-0.5 text-[10px] leading-none tabular-nums cursor-pointer transition-colors hover:brightness-150"
              style={{ background: "rgba(0, 0, 0, 0.35)", color: "var(--theme-fg-muted)" }}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: "#22c55e" }} />
              {portNums[0]}
              {portNums.length > 1 && `+${portNums.length - 1}`}
            </button>
          )}
          {isWorktree && (
            <TreeStructureIcon size={12} className="text-amber-400 flex-shrink-0" />
          )}
          <span className="relative flex-shrink-0 flex items-center justify-center" style={{ width: 18, height: 18 }}>
            {index < 9 && (
              <span
                className={`pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] transition-opacity ${showClose ? "opacity-0" : "opacity-50 group-hover:opacity-0"}`}
                style={{ color: isActive ? "var(--theme-fg)" : "var(--theme-fg-muted)" }}
              >
                {"⌘"}{index + 1}
              </span>
            )}
            <button
              data-hint-group="row-controls"
              onClick={(e) => onTabRemove(e, tab)}
              className={`absolute inset-0 flex items-center justify-center cursor-pointer transition-opacity hover:bg-[var(--theme-bg-hover)] ${showClose ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
              style={{ borderRadius: 4 }}
            >
              <XIcon size={14} style={{ color: isActive ? activeColor : inactiveColor }} />
            </button>
          </span>
        </div>
        <div
          className="relative flex items-center gap-2 pl-2 pr-1 py-1.5"
          style={{
            color: isActive ? activeColor : inactiveColor,
            fontWeight: isActive ? 600 : undefined,
          }}
        >
          {isPinned && (
            <PushPinIcon
              size={11}
              weight="fill"
              className="flex-shrink-0"
              style={{ color: isActive ? activeColor : "var(--theme-fg-faint)" }}
            />
          )}
          <span className="truncate min-w-0 text-sm">{tab.name}</span>
          {/* Holds the status indicator right, which the name's flex-1 used to do. */}
          <span className="flex-1" />
          <BranchStatusIndicator status={statuses?.[tab.path]} />
        </div>
      </>
    );
  };

  const renderTerminal = (workspacePath: string, term: WorkspaceTerminal, i: number) => {
    const info = termStatus[term.sessionId];
    const status = info?.status ?? "idle";
    const isClaude = status === "claude";
    const background = termBg(status);
    const fallback = status === "claude" ? "claude working" : status === "working" ? "working" : "idle";
    const label = info?.label?.trim() || fallback;
    return (
      <div
        key={term.sessionId}
        title={`Terminal ${i + 1} — ${term.cwd} (${label})${info?.needsInput ? " — waiting for you" : ""}`}
        className="flex items-center gap-1.5 w-full min-w-0 rounded-[3px]"
      >
        <span
          className={`flex items-center justify-center flex-shrink-0 rounded-[3px] ${isClaude ? "terminal-pulse" : ""} ${info?.needsInput ? "terminal-needs-input" : ""}`}
          style={{ width: 12, height: 12, background, color: "var(--theme-bg)" }}
        >
          <TerminalIcon size={9} weight="bold" />
        </span>
        <span className="truncate text-xs" style={{ color: "var(--theme-fg-muted)" }}>
          {label}
        </span>
      </div>
    );
  };

  // Same chip shape as a terminal, but a static blue badge — deliberately outside
  // termBg's amber/accent/green range so it never reads as a terminal status.
  const renderWeb = (web: WorkspaceWeb) => (
    <div key={web.id} title={web.url} className="flex items-center gap-1.5 w-full min-w-0 rounded-[3px]">
      <span
        className="flex items-center justify-center flex-shrink-0 rounded-[3px]"
        style={{ width: 12, height: 12, background: "var(--theme-info, #61afef)", color: "var(--theme-bg)" }}
      >
        <GlobeIcon size={9} weight="bold" />
      </span>
      <span className="truncate text-xs" style={{ color: "var(--theme-fg-muted)" }}>
        {webTabLabel(web.url)}
      </span>
    </div>
  );

  const renderWorkspace = (tab: Tab, index: number, isPinned: boolean) => {
    const terms = terminalsByWs[tab.path] || [];
    const webs = webTabsByWs[tab.path] || [];
    const isActive = currentDirectory === tab.path;
    const isDragging = dragIndex === index;
    const isDropTarget = dropIndex === index && dragIndex !== index;
    const dropBefore = isDropTarget && dragIndex !== null && dragIndex > index;
    const dropAfter = isDropTarget && dragIndex !== null && dragIndex < index;
    const tabColor = tab.color;
    const activeBg = tabColor ? withAlpha(tabColor, 0.18) : "var(--theme-bg-surface)";
    const inactiveBg = "rgba(255, 255, 255, 0.035)";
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
        className="group relative rounded-md transition-colors cursor-pointer mb-2 mx-1 p-2"
        style={{
          background: isActive ? activeBg : inactiveBg,
          opacity: isDragging ? 0.4 : 1,
          // Outline, not border — it draws outside the box, so no layout shift
          // between the active and inactive card.
          outline: isActive && tabColor ? `1px solid ${tabColor}` : undefined,
        }}
        onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = tabColor ? withAlpha(tabColor, 0.1) : "var(--theme-bg-hover)"; }}
        onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = inactiveBg; }}
        onClick={() => onTabClick(tab)}
        title={tab.path}
      >
        {(dropBefore || dropAfter) && (
          <span
            aria-hidden
            className="pointer-events-none absolute left-1 right-1 h-0.5 rounded-full"
            style={{
              background: "var(--theme-accent)",
              top: dropBefore ? -1 : undefined,
              bottom: dropAfter ? -1 : undefined,
            }}
          />
        )}
        {renderRow(tab, index, isPinned)}
        <AnimatedChipList
          chips={[...terms, ...webs]}
          renderChip={(c, i) => ("sessionId" in c ? renderTerminal(tab.path, c, i) : renderWeb(c))}
        />
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full" data-hint-group="workspaces">
      <div className="flex-1 overflow-y-auto px-1 py-1">
        {pinned.length > 0 && (
          <>
            <button
              data-hint-group="sidebar-chrome"
              onClick={() => setPinnedCollapsed((v) => !v)}
              title="Toggle pinned (⌘0)"
              className="flex items-center gap-1 w-full px-2 py-1 rounded-md cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
              style={{ color: "var(--theme-fg-faint)" }}
            >
              <CaretRightIcon
                size={10}
                weight="bold"
                className={`flex-shrink-0 transition-transform ${pinnedCollapsed ? "" : "rotate-90"}`}
              />
              <span className="text-[10px] font-medium uppercase tracking-wide">Pinned</span>
              <span className="text-[10px] tabular-nums">{pinned.length}</span>
              {pinnedCollapsed && pinnedTermStatus && (
                <span
                  className={`ml-auto flex items-center justify-center flex-shrink-0 rounded-[3px] ${pinnedTermStatus === "claude" ? "terminal-pulse" : ""} ${pinnedNeedsInput ? "terminal-needs-input" : ""}`}
                  style={{ width: 12, height: 12, background: termBg(pinnedTermStatus), color: "var(--theme-bg)" }}
                  title={`${pinnedTerms.length} terminal${pinnedTerms.length === 1 ? "" : "s"} in pinned workspaces${pinnedNeedsInput ? " — one is waiting for you" : ""}`}
                >
                  <TerminalIcon size={9} weight="bold" />
                </span>
              )}
            </button>
            <div
              className={`grid ${animatePinned ? "transition-[grid-template-rows] duration-200 ease-out" : ""} ${pinnedCollapsed ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`}
            >
              <div className="overflow-hidden">
                {pinned.map((tab, i) => renderWorkspace(tab, i, true))}
              </div>
            </div>
          </>
        )}
        {pinned.length > 0 && tabs.length > 0 && (
          <div className="mx-2 mt-0 mb-2 h-px" style={{ background: "var(--theme-border)" }} />
        )}
        <OrphanedWorkspaces orphans={orphanedWorkspaces} onOpen={onOpenOrphan} onClose={onCloseOrphan} />
        {tabs.map((tab, j) => renderWorkspace(tab, (pinnedCollapsed ? 0 : pinnedCount) + j, false))}
        {pinned.length === 0 && tabs.length === 0 && (
          <div className="px-3 py-2 text-xs" style={{ color: "var(--theme-fg-faint)" }}>
            No workspaces
          </div>
        )}
      </div>
      {portMenu && (
        <div
          ref={portMenuRef}
          data-hint-group="overlay"
          className="fixed z-50 rounded-md shadow-lg py-1 dropdown-animate-in [-webkit-app-region:no-drag]"
          style={{
            left: portMenu.x,
            top: portMenu.y,
            background: "var(--theme-bg-widget)",
            border: "1px solid var(--theme-border)",
          }}
        >
          {portMenu.ports.map((port) => (
            <button
              key={port}
              onClick={() => {
                void onClosePort?.(port);
                setPortMenu(null);
              }}
              title={`Kill port ${port}`}
              className="group/port w-full flex items-center gap-2 pl-3 pr-2 py-1.5 text-xs text-left tabular-nums cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
              style={{ color: "var(--theme-fg)" }}
            >
              <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: "#22c55e" }} />
              <span className="flex-1">{port}</span>
              <SkullIcon
                size={14}
                weight="fill"
                className="flex-shrink-0 transition-colors group-hover/port:text-red-400"
                style={{ color: "var(--theme-fg-faint)" }}
              />
            </button>
          ))}
        </div>
      )}
      {colorMenu && (
        <div
          ref={colorMenuRef}
          data-hint-group="overlay"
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
          <button
            onClick={() => {
              onTabHide(colorMenu.tab);
              setColorMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg)" }}
          >
            <EyeSlashIcon size={14} style={{ color: "var(--theme-fg-muted)" }} className="flex-shrink-0" />
            <span>Hide Tab</span>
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
