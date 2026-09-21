import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { XIcon, TreeStructureIcon, PushPinIcon, PushPinSlashIcon, TerminalIcon, GlobeIcon, GithubLogoIcon, EyeSlashIcon, SkullIcon, FlowArrowIcon } from "@phosphor-icons/react";
import type { Tab, BranchStatus } from "../../types/app";
import { getWorktreeContext } from "../../services/git/gitWorktreeOperations";
import { getRepoName } from "../../services/git/gitRepositoryOperations";
import { prBadge, type PrBadge } from "../../services/git/prStatus";
import type { PrInfo } from "../../services/git/gitUtils";
import { TerminalSendBar } from "./TerminalSendBar";
import {
  pendingSendsAtom,
  selectedTerminalsAtom,
  selectedWorkspacesAtom,
  toggleTerminalAtom,
  toggleWorkspaceAtom,
} from "../../stores/terminalSendStore";
import { terminalsByWorkspaceAtom, webTabsByWorkspaceAtom, panelTabsByWorkspaceAtom, chippedWorkspacesAtom, terminalStatusAtom, activeChipAtom, openAgentsAtom, termBg, type WorkspaceTerminal, type WorkspaceWeb, type WorkspacePanel, type TermStatus } from "../../stores/editorStore";
import { agentsGroupAtom, liveRunAtom } from "../../stores/workflowStore";
import { webTabLabel, PANEL_ICONS } from "../Editor/EditorGroup";
import { collapsedGroupsAtom, chippedCollapsedAtom, pinnedCollapsedAtom, pinnedChippedCollapsedAtom, toggleGroupCollapsedAtom, togglePinnedSectionAtom, collapseTickAtom } from "../../stores/searchStore";
import { bucketByGroup, groupKey, numberedRows } from "../../services/workspaces/workspaceActions";
import { darken } from "../../stores/themeStore";
import { BranchStatusIndicator } from "./BranchStatusIndicator";
import { OrphanedWorkspaces, type OrphanedWorkspace } from "./OrphanedWorkspaces";
import { StackCaret } from "../StackCaret";
import { BarbCaret } from "../BarbCaret";
import { formatAge } from "../../utils/timeUtils";
import { useAnimatedList } from "../../hooks/useAnimatedList";

const TAB_COLORS = [
  { name: "Blue", value: "#60a5fa" },
  { name: "Purple", value: "#c084fc" },
  { name: "Rose", value: "#fb7185" },
  { name: "Teal", value: "#2dd4bf" },
  { name: "Amber", value: "#fbbf24" },
];

// `beforePath` is the row the dragged one lands in front of, null to append.
// Expressed that way rather than as a target index because the index of the same
// visual slot differs by one between dragging up and dragging down.
// Always derived from the committed list — folding a preview into itself drifts.
// Returns the input reference unchanged when nothing moves; callers use that
// identity to decide whether there is anything to commit.
// The dragged card lands in front of the first row it has reached — "reached"
// meaning its top edge has crossed that row's bottom edge. Measured off the card,
// not the pointer, so where you grabbed it doesn't change how far you must drag.
// Peers must be in visual order and exclude the dragged row.
export const targetBefore = (
  peers: { path: string; bottom: number }[],
  draggedTop: number
): string | null => peers.find((p) => p.bottom > draggedTop)?.path ?? null;

export const previewOrder = <T extends { path: string }>(
  list: T[],
  dragPath: string | null,
  beforePath: string | null
): T[] => {
  if (!dragPath) return list;
  const moved = list.find((t) => t.path === dragPath);
  if (!moved) return list;
  const next = list.filter((t) => t.path !== dragPath);
  const at = beforePath ? next.findIndex((t) => t.path === beforePath) : -1;
  if (at < 0) next.push(moved);
  else next.splice(at, 0, moved);
  const same = next.every((t, i) => t === list[i]);
  return same ? list : next;
};

const withAlpha = (hex: string, alpha: number): string => {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, "0");
  return `${hex}${a}`;
};

// WCAG relative luminance, not a channel average — #fbbf24 and #2dd4bf read far brighter than the other swatches and white on them fails.
const onColor = (hex: string): string => {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return "#ffffff";
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? "#101010" : "#ffffff";
};

// Chips keep a black scrim of their own, so their label stays white even on a fill light enough to need dark text.
const onFill = (hex: string): React.CSSProperties =>
  ({
    "--row-fg": onColor(hex),
    "--row-fg-faint": withAlpha(onColor(hex), 0.62),
    "--chip-scrim": "rgba(0, 0, 0, 0.35)",
    "--chip-fg": "rgba(255, 255, 255, 0.72)",
  }) as React.CSSProperties;

// A group has no color of its own — it shows the one its rows agree on, so
// coloring the group is just coloring its tabs.
const sharedColor = <T extends { color?: string }>(rows: T[]): string | undefined =>
  rows.length > 0 && rows.every((r) => r.color === rows[0].color) ? rows[0].color : undefined;

// `of` reads as "n of x" — a collapsed group drawing only its chipped cards owes
// you both numbers, or the badge looks like the group shrank.
const CountBadge = ({ count, of, color }: { count: number; of?: number; color?: string }) => (
  <span
    className="flex-shrink-0 rounded-full px-1.5 py-0.5 text-[10px] leading-none tabular-nums"
    style={{ background: color ? withAlpha(color, 0.18) : "rgba(0, 0, 0, 0.35)" }}
  >
    {of === undefined ? count : `${count}/${of}`}
  </span>
);

// Carries no PR data: useAnimatedList snapshots an entry until the id set
// changes, so anything mutable has to be read at render time, the same way a
// terminal chip reads its status out of terminalStatusAtom.
type PrChip = { id: string; isPr: true };

type Chip = WorkspaceTerminal | WorkspaceWeb | WorkspacePanel | PrChip;

// GitHub's own greens, not the theme's, so the badge reads as "this is GitHub"
// the way the web chip's blue reads as "this is a browser" — and either way it
// stays outside termBg's range so it never looks like a terminal status.
const PR_BADGE_BG: Record<PrBadge, string> = {
  failed: "var(--theme-error)",
  running: "var(--theme-warning)",
  approved: "#3fb950",
  idle: "#238636",
};

type TermSummary = { count: number; status: TermStatus | null; needsInput: boolean };

// The one indicator a collapsed section gets: what its rows are doing, when you
// can no longer see their chips. Null status = no terminals, nothing to show.
const StatusBadge: React.FC<{ summary: TermSummary; where: string }> = ({ summary, where }) => {
  if (!summary.status) return null;
  return (
    <span
      className={`ml-auto flex items-center justify-center flex-shrink-0 rounded-[3px] ${summary.status === "claude" ? "terminal-pulse" : ""} ${summary.needsInput ? "terminal-needs-input" : ""}`}
      style={{ width: 12, height: 12, background: termBg(summary.status), color: "var(--theme-bg)" }}
      title={`${summary.count} terminal${summary.count === 1 ? "" : "s"} in ${where}${summary.needsInput ? " — one is waiting for you" : ""}`}
    >
      <TerminalIcon size={9} weight="bold" />
    </span>
  );
};

const AnimatedChipList: React.FC<{
  chips: Chip[];
  renderChip: (chip: Chip) => React.ReactNode;
}> = ({ chips, renderChip }) => {
  // Clip row overflow only while rows are collapsing/expanding. At rest the
  // Claude pulse's box-shadow has to spill past the row, which overflow-hidden
  // would crop to only the right (same brief-arming idea as the pinned section).
  const { entries: items, animating, hasLive, remove } = useAnimatedList(chips);
  // The hook only refreshes its snapshot when the id set changes, so draw live chips and fall back to the snapshot only while exiting.
  const live = new Map(chips.map((c) => [c.id, c]));

  if (items.length === 0) return null;

  // Outer collapse tracks whether any row is live, so the padding collapses in
  // sync with the last row's exit instead of popping after it.
  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows] duration-200 ease-out"
      style={{ gridTemplateRows: hasLive ? "1fr" : "0fr" }}
    >
      <div className={animating ? "overflow-hidden" : ""}>
        {/* Margin + padding sum to 16px so the chips still start in the caret's column. */}
        <div className="flex flex-col gap-0.5 ml-1 mr-1 mt-1 mb-1.5 px-3 py-2.5 rounded bg-[var(--chip-scrim,transparent)]">
          {items.map((it) => (
            <div
              key={it.item.id}
              className="grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows] duration-200 ease-out"
              style={{ gridTemplateRows: it.phase === "shown" ? "1fr" : "0fr" }}
              onTransitionEnd={(e) => {
                if (e.propertyName === "grid-template-rows" && it.phase === "exit") {
                  remove(it.item.id);
                }
              }}
            >
              <div className={animating ? "overflow-hidden" : ""}>{renderChip(live.get(it.item.id) ?? it.item)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// A collapsing group unmounts its rows, and a grid row with nothing left to clip
// has no height to transition — so the rows exit the same way the chips do, each
// on its own 0fr. Rendered from `rows` by path, never from the snapshot, or a
// card would freeze its color and chips until the group's row set changed.
const GroupRows: React.FC<{
  rows: Tab[];
  members: Tab[];
  render: (tab: Tab) => React.ReactNode;
}> = ({ rows, members, render }) => {
  const { entries, animating, remove } = useAnimatedList(
    rows.map((tab) => ({ id: tab.path, tab }))
  );
  const live = new Map(rows.map((t) => [t.path, t]));
  // `members` is the group's own order, drag preview included, and it drives the
  // render: useAnimatedList keeps entries in the order they first arrived, so
  // reading the order off the hook would freeze every reorder. It also decides
  // what may animate out — a card that left the group entirely (dragged to
  // another, closed, pinned) is drawn elsewhere already, and a ghost of it here
  // would hold the FLIP registration its live copy needs.
  const order = new Map(members.map((t, i) => [t.path, i]));
  const visible = entries
    .filter((e) => e.phase !== "exit" || order.has(e.item.id))
    .sort((a, b) => order.get(a.item.id)! - order.get(b.item.id)!);
  return (
    <>
      {visible.map((e) => (
        <div
          key={e.item.id}
          className="grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows] duration-200 ease-out"
          style={{ gridTemplateRows: e.phase === "shown" ? "1fr" : "0fr" }}
          onTransitionEnd={(ev) => {
            if (ev.propertyName === "grid-template-rows" && e.phase === "exit") remove(e.item.id);
          }}
        >
          <div className={animating ? "overflow-hidden" : ""}>
            {render(live.get(e.item.id) ?? e.item.tab)}
          </div>
        </div>
      ))}
    </>
  );
};

// One menu for a card and for a group header: the swatches write every path in
// it, and only a card gets the pin/hide rows.
type ColorMenu = { x: number; y: number; paths: string[]; color?: string } & (
  | { tab: Tab; isPinned: boolean }
  | { group: string }
);

interface WorkspacesPanelProps {
  tabs: Tab[];
  pinned: Tab[];
  groups: string[];
  currentDirectory: string;
  portsByPath?: Record<string, { port: string }[]>;
  onClosePort?: (port: string) => void | Promise<void>;
  onTabClick: (tab: Tab) => void;
  onTabRemove: (e: React.MouseEvent<HTMLButtonElement>, tab: Tab) => void;
  onTabReorder: (tabs: Tab[]) => void;
  onPinnedReorder: (pinned: Tab[]) => void;
  onTabColorChange: (paths: string[], color: string | null) => void;
  onTabPinToggle: (tab: Tab) => void;
  onTabHide: (tab: Tab) => void;
  onTabSetGroup: (tab: Tab, group: string | null) => void;
  onGroupRemove: (name: string) => void;
  onChipClick?: (workspacePath: string, tabId: string) => void;
  prsByPath?: Record<string, PrInfo>;
  statuses?: Record<string, BranchStatus>;
  orphanedWorkspaces: OrphanedWorkspace[];
  onOpenOrphan: (path: string, name: string) => void;
  onCloseOrphan: (path: string, name: string) => void;
}

export const WorkspacesPanel: React.FC<WorkspacesPanelProps> = ({
  tabs,
  pinned,
  groups,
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
  onTabSetGroup,
  onGroupRemove,
  onChipClick,
  prsByPath,
  statuses,
  orphanedWorkspaces,
  onOpenOrphan,
  onCloseOrphan,
}) => {
  const [dragPath, setDragPath] = useState<string | null>(null);
  const [overPath, setOverPath] = useState<string | null>(null);
  const [overGroup, setOverGroup] = useState<string | null>(null);
  const [worktreePaths, setWorktreePaths] = useState<Set<string>>(new Set());
  const [repoNames, setRepoNames] = useState<Record<string, string>>({});
  const [createdAt, setCreatedAt] = useState<Record<string, number>>({});
  const [colorMenu, setColorMenu] = useState<ColorMenu | null>(null);
  const run = useAtomValue(liveRunAtom);
  const openAgents = useSetAtom(openAgentsAtom);
  const setAgentsGroup = useSetAtom(agentsGroupAtom);
  const colorMenuRef = useRef<HTMLDivElement>(null);
  const [portMenu, setPortMenu] = useState<{ x: number; y: number; ports: string[] } | null>(null);
  const portMenuRef = useRef<HTMLDivElement>(null);
  const pinnedCollapsed = useAtomValue(pinnedCollapsedAtom);
  const pinnedChippedCollapsed = useAtomValue(pinnedChippedCollapsedAtom);
  const collapsedGroups = useAtomValue(collapsedGroupsAtom);
  const chippedCollapsed = useAtomValue(chippedCollapsedAtom);
  const chipped = useAtomValue(chippedWorkspacesAtom);

  // The grid-rows transitions below are only meant to animate the collapse
  // toggles. Left on permanently they also animate incidental height changes
  // (switching tabs momentarily scrambles terminal counts, add/remove a
  // terminal), so arm them only for the toggle. The tick rides in with the
  // collapse itself, so the class is there for the same style change that moves
  // the row — one render later and the height has already snapped.
  const collapseTick = useAtomValue(collapseTickAtom);
  const [settledTick, setSettledTick] = useState(collapseTick);
  const animate = collapseTick !== settledTick;
  useEffect(() => {
    if (!animate) return;
    const id = setTimeout(() => setSettledTick(collapseTick), 250);
    return () => clearTimeout(id);
  }, [animate, collapseTick]);

  const toggleGroup = useSetAtom(toggleGroupCollapsedAtom);
  const togglePinnedSection = useSetAtom(togglePinnedSectionAtom);

  const terminalsByWs = useAtomValue(terminalsByWorkspaceAtom);
  const webTabsByWs = useAtomValue(webTabsByWorkspaceAtom);
  const panelTabsByWs = useAtomValue(panelTabsByWorkspaceAtom);
  const termStatus = useAtomValue(terminalStatusAtom);
  const selectedTerminals = useAtomValue(selectedTerminalsAtom);
  const toggleTerminal = useSetAtom(toggleTerminalAtom);
  const selectedWorkspaces = useAtomValue(selectedWorkspacesAtom);
  const toggleWorkspace = useSetAtom(toggleWorkspaceAtom);
  const pendingSends = useAtomValue(pendingSendsAtom);

  // Aggregate terminal state across a set of workspaces, for the indicator shown
  // on a collapsed section's header. Priority: claude > working > idle.
  const termSummary = (paths: string[]): TermSummary => {
    const terms = paths.flatMap((p) => terminalsByWs[p] ?? []);
    return {
      count: terms.length,
      status:
        terms.length === 0
          ? null
          : terms.some((t) => termStatus[t.sessionId]?.status === "claude")
            ? "claude"
            : terms.some((t) => termStatus[t.sessionId]?.status === "working")
              ? "working"
              : "idle",
      needsInput: terms.some((t) => termStatus[t.sessionId]?.needsInput),
    };
  };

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

  // Snapshot of committed row edges, taken once per drag. Hit-testing the DOM
  // instead would consult rows mid-slide and land the drop one slot short.
  const slots = useRef<{ path: string; group: string; top: number; bottom: number }[]>([]);
  const grabOffset = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);

  // One caret for the whole strip, moved to whichever chip the editor is showing.
  // Scoped by card, because two workspaces can hold a web tab on the same URL and
  // a web tab's id is its opening URL — [data-chip-id] alone isn't unique.
  // With no chip active the name row stands in — it carries a data-chip-id of the
  // workspace directory path. Real chip ids are terminal:/web:/<panel>:panel, or
  // for an image tab a file path, which is never its own directory.
  const activeChip = useAtomValue(activeChipAtom);
  const dotRef = useRef<HTMLSpanElement>(null);
  const place = useCallback(() => {
    const dot = dotRef.current;
    const box = listRef.current;
    if (!dot || !box) return;
    const target = activeChip ?? { dir: currentDirectory, id: currentDirectory };
    const chip = box.querySelector<HTMLElement>(
      `[data-tab-path="${CSS.escape(target.dir)}"] [data-chip-id="${CSS.escape(target.id)}"]`
    );
    // A folded section clips its cards instead of unmounting them, so the chip still measures full height.
    const folded = (el: HTMLElement) => {
      for (let p = el.parentElement; p && p !== box; p = p.parentElement) if (!p.clientHeight) return true;
      return false;
    };
    const r = chip?.getBoundingClientRect();
    if (!r?.height || folded(chip!)) {
      dot.style.opacity = "0";
      return;
    }
    const b = box.getBoundingClientRect();
    const x = r.left - b.left - 13;
    const y = r.top - b.top + box.scrollTop + r.height / 2 - 5;
    dot.style.transform = `translate(${x}px, ${y}px)`;
    dot.style.opacity = "1";
  }, [activeChip, currentDirectory]);
  // No dep array: rows change height and shift when any workspace gains or loses
  // a chip, with the selection unchanged, and the dot has to follow.
  useLayoutEffect(place);

  // Every fold animates grid-template-rows, so the render that starts one measures the old layout.
  useEffect(() => {
    const box = listRef.current;
    if (!box) return;
    const onEnd = (e: TransitionEvent) => {
      if (e.propertyName === "grid-template-rows") place();
    };
    box.addEventListener("transitionend", onEnd);
    return () => box.removeEventListener("transitionend", onEnd);
  }, [place]);

  const peersOf = (path: string) => {
    const group = slots.current.find((s) => s.path === path)?.group;
    return slots.current.filter((s) => s.group === group && s.path !== path);
  };

  const handleDragStart = (e: React.DragEvent, path: string) => {
    setDragPath(path);
    e.dataTransfer.effectAllowed = "move";
    slots.current = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>("[data-tab-path]") ?? []
    ).map((n) => {
      const r = n.getBoundingClientRect();
      return {
        path: n.dataset.tabPath!,
        group: n.dataset.tabGroup!,
        top: r.top,
        bottom: r.bottom,
      };
    });
    const self = slots.current.find((s) => s.path === path);
    grabOffset.current = self ? e.clientY - self.top : 0;
    // Seeding through the same rule leaves the preview a no-op until the card
    // actually moves; a null seed would read as "append".
    setOverPath(targetBefore(peersOf(path), self?.top ?? e.clientY));
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!dragPath) return;
    e.dataTransfer.dropEffect = "move";
    setOverPath(
      targetBefore(peersOf(dragPath), e.clientY - grabOffset.current)
    );
  };

  // Previewed per bucket, not over the flat list: "append" (a null overPath) means
  // the end of the row's own group, otherwise a downward drag would fling it out
  // of the group and onto the bottom of the strip.
  const buckets = bucketByGroup(tabs, groups);
  const previewPinned = previewOrder(pinned, dragPath, overPath);
  const previewGroups = buckets.groups.map((g) => ({
    name: g.name,
    rows: previewOrder(g.rows, dragPath, overPath),
  }));
  const previewUngrouped = previewOrder(buckets.ungrouped, dragPath, overPath);
  const flatTabs = [...previewGroups.flatMap((g) => g.rows), ...previewUngrouped];
  // ⌘1-9 numbers what's on screen, so a collapsed group's rows give up their
  // slots. Off the preview buckets, so the digits track a drag in flight.
  // A collapsed group still draws the cards with a chip list under them — they are
  // the panel's only live state — until that group's chips are folded away too.
  const survives = (tab: Tab, group: string) =>
    !chippedCollapsed.includes(group) && chipped.has(tab.path);
  const shownRows = (name: string, rows: Tab[]) =>
    collapsedGroups.includes(name) ? rows.filter((t) => survives(t, name)) : rows;
  const shownPinned = pinnedCollapsed
    ? previewPinned.filter((t) => !pinnedChippedCollapsed && chipped.has(t.path))
    : previewPinned;
  const pinnedPartial = shownPinned.length > 0 && shownPinned.length < pinned.length;
  const numbered = numberedRows(
    shownPinned,
    { groups: previewGroups, ungrouped: previewUngrouped },
    collapsedGroups,
    survives
  );

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const tabsMoved =
      previewUngrouped !== buckets.ungrouped ||
      previewGroups.some((g, i) => g.rows !== buckets.groups[i].rows);
    if (previewPinned !== pinned) onPinnedReorder(previewPinned);
    else if (tabsMoved) onTabReorder(flatTabs);
    // Cleared here, not in dragEnd — React batches these with the commit above so
    // the order never renders un-previewed, which would animate back and forward.
    setDragPath(null);
    setOverPath(null);
    setOverGroup(null);
  };

  // Dropping on a header moves the tab into that group instead of reordering.
  const handleGroupDrop = (name: string) => (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const tab = tabs.find((t) => t.path === dragPath);
    if (tab && tab.group !== name) onTabSetGroup(tab, name);
    setDragPath(null);
    setOverPath(null);
    setOverGroup(null);
  };

  const handleDragEnd = () => {
    setDragPath(null);
    setOverPath(null);
    setOverGroup(null);
  };

  const renderRow = (tab: Tab, index: number, isPinned: boolean) => {
    const isActive = currentDirectory === tab.path;
    // lsof lists IPv4 and IPv6 rows separately, so the same port shows up twice.
    const portNums = [...new Set((portsByPath?.[tab.path] ?? []).map((p) => p.port.replace(/^:/, "")))];
    const isGone = statuses?.[tab.path]?.exists === false;
    const isWorktree = worktreePaths.has(tab.path);
    const tabColor = tab.color;
    const inactiveColor = tabColor || "var(--theme-fg-muted)";
    const activeColor = "var(--row-fg, var(--theme-fg))";
    const showClose = isActive || isGone;
    const repoName = repoNames[tab.path];
    const created = createdAt[tab.path];
    // A worktree dir is named for its branch, so the segment would just repeat a label already on the card.
    const branch = statuses?.[tab.path]?.branch;
    const showBranch = branch && branch !== tab.name && branch !== repoName;
    return (
      <>
        {/* Unconditional: the controls live here, so it can't be gated on the
            metadata text the way the old standalone line was. */}
        <div className="relative flex items-center gap-2 pl-4 pr-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <BranchStatusIndicator status={statuses?.[tab.path]} />
            <span
              className="truncate min-w-0 text-[10px]"
              style={{ color: "var(--row-fg-faint, var(--theme-fg-faint))", fontWeight: 400 }}
              title={created ? `Created ${new Date(created).toLocaleString()}` : undefined}
            >
              {[repoName, showBranch && branch, created && formatAge(Date.now() - created)]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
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
              style={{ background: "rgba(0, 0, 0, 0.35)", color: "var(--chip-fg, var(--theme-fg-muted))" }}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: "#22c55e" }} />
              {portNums[0]}
              {portNums.length > 1 && `+${portNums.length - 1}`}
            </button>
          )}
          {isWorktree && (
            <TreeStructureIcon size={12} className="flex-shrink-0" style={{ color: "var(--row-fg, #fbbf24)" }} />
          )}
          <span className="relative flex-shrink-0 flex items-center justify-center" style={{ width: 18, height: 18 }}>
            {index >= 0 && index < 9 && (
              <span
                className={`pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] transition-opacity ${showClose ? "opacity-0" : "opacity-50 group-hover:opacity-0"}`}
                style={{ color: isActive ? "var(--row-fg, var(--theme-fg))" : "var(--theme-fg-muted)" }}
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
          className="relative flex items-center gap-2 pl-4 pr-1 py-1.5"
          style={{
            color: isActive ? activeColor : inactiveColor,
            fontWeight: isActive ? 600 : undefined,
          }}
        >
          {/* Inner wrapper, not the padded row: the caret measures from its left
              edge and has to land in the same column as the chips below. */}
          <div data-chip-id={tab.path} className="flex items-center gap-2 min-w-0">
            {isPinned && (
              <PushPinIcon
                size={11}
                weight="fill"
                className="flex-shrink-0"
                style={{ color: isActive ? activeColor : "var(--theme-fg-faint)" }}
              />
            )}
            <span className="truncate min-w-0 text-sm">{tab.name}</span>
          </div>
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
    const label = [term.name, info?.label?.trim()].filter(Boolean).join(" · ") || fallback;
    const isSelected = selectedTerminals.includes(term.sessionId);
    const queued = pendingSends[term.sessionId]?.length ?? 0;
    return (
      <div
        key={term.sessionId}
        data-chip-id={term.id}
        title={`Terminal ${i + 1} — ${term.cwd} (${label})${info?.needsInput ? " — waiting for you" : ""}${queued ? ` — ${queued} queued` : ""}\n⌘-click to select`}
        className="relative flex items-center gap-1.5 w-full min-w-0 rounded-[3px] cursor-pointer"
        onClick={(e) => {
          e.stopPropagation();
          // Plain click still focuses the terminal; selecting is deliberately a modifier
          // so the fleet gesture never costs the single-terminal one.
          if (e.metaKey || e.ctrlKey) {
            toggleTerminal(term.sessionId);
            return;
          }
          onChipClick?.(workspacePath, term.id);
        }}
      >
        {/* In the gutter rather than in the flow: a marker that reserved width would
            shift every chip out of the caret's column whether selected or not. */}
        {isSelected && (
          <span
            aria-hidden
            className="pointer-events-none absolute rounded-full"
            style={{ left: -7, top: "50%", marginTop: -2, width: 4, height: 4, background: "var(--theme-accent)" }}
          />
        )}
        <span
          className={`flex items-center justify-center flex-shrink-0 rounded-[3px] ${isClaude ? "terminal-pulse" : ""} ${info?.needsInput ? "terminal-needs-input" : ""}`}
          style={{ width: 12, height: 12, background, color: "var(--theme-bg)" }}
        >
          <TerminalIcon size={9} weight="bold" />
        </span>
        <span className="truncate text-xs" style={{ color: "var(--chip-fg, var(--theme-fg-muted))" }}>
          {label}
        </span>
        {queued > 0 && (
          <span
            className="ml-auto flex-shrink-0 rounded px-1 text-[10px] leading-none tabular-nums"
            title={`${queued} waiting for this terminal to reach a prompt`}
            style={{ background: "var(--theme-accent)", color: "var(--theme-bg)" }}
          >
            {queued}
          </span>
        )}
      </div>
    );
  };

  // Display-only, unlike every other chip: a PR has no tab to focus. Null while
  // the row plays its exit transition, after the PR itself is already gone.
  const renderPr = (workspacePath: string) => {
    const pr = prsByPath?.[workspacePath];
    if (!pr) return null;
    const badge = prBadge(pr);
    return (
      <div
        data-chip-id={`pr:${pr.number}`}
        title={pr.url}
        className="flex items-center gap-1.5 w-full min-w-0 rounded-[3px]"
      >
        <span
          className={`flex items-center justify-center flex-shrink-0 rounded-[3px] ${badge === "running" ? "terminal-pulse" : ""}`}
          style={{ width: 12, height: 12, background: PR_BADGE_BG[badge], color: "var(--theme-bg)", "--pulse-color": PR_BADGE_BG[badge] } as React.CSSProperties}
        >
          <GithubLogoIcon size={9} weight="bold" />
        </span>
        <span className="truncate text-xs" style={{ color: "var(--chip-fg, var(--theme-fg-muted))" }}>
          #{pr.number} {pr.title}
        </span>
      </div>
    );
  };

  // Same chip shape as a terminal, but a static blue badge — deliberately outside
  // termBg's amber/accent/green range so it never reads as a terminal status.
  const renderWeb = (workspacePath: string, web: WorkspaceWeb) => (
    <div
      key={web.id}
      data-chip-id={web.id}
      title={web.url}
      className="flex items-center gap-1.5 w-full min-w-0 rounded-[3px] cursor-pointer"
      onClick={(e) => {
        e.stopPropagation();
        onChipClick?.(workspacePath, web.id);
      }}
    >
      <span
        className="flex items-center justify-center flex-shrink-0 rounded-[3px]"
        style={{ width: 12, height: 12, background: "var(--theme-info, #61afef)", color: "var(--theme-bg)" }}
      >
        <GlobeIcon size={9} weight="bold" />
      </span>
      <span className="truncate text-xs" style={{ color: "var(--chip-fg, var(--theme-fg-muted))" }}>
        {webTabLabel(web.url)}
      </span>
    </div>
  );

  // Same chip shape again, colored per panel type from the shared PANEL_ICONS
  // table so a chip and its editor tab always carry the same icon.
  const renderPanel = (workspacePath: string, panel: WorkspacePanel) => {
    const { Icon, color } = PANEL_ICONS[panel.mode];
    return (
      <div
        key={panel.id}
        data-chip-id={panel.id}
        title={panel.label}
        className="flex items-center gap-1.5 w-full min-w-0 rounded-[3px] cursor-pointer"
        onClick={(e) => {
          e.stopPropagation();
          onChipClick?.(workspacePath, panel.id);
        }}
      >
        <span
          className="flex items-center justify-center flex-shrink-0 rounded-[3px]"
          style={{ width: 12, height: 12, background: color, color: "var(--theme-bg)" }}
        >
          <Icon size={9} weight="bold" />
        </span>
        <span className="truncate text-xs" style={{ color: "var(--chip-fg, var(--theme-fg-muted))" }}>
          {panel.label}
        </span>
      </div>
    );
  };

  const renderWorkspace = (tab: Tab, index: number, isPinned: boolean) => {
    const terms = terminalsByWs[tab.path] || [];
    const webs = webTabsByWs[tab.path] || [];
    const panels = panelTabsByWs[tab.path] || [];
    const pr = prsByPath?.[tab.path];
    const isActive = currentDirectory === tab.path;
    const isDragging = dragPath === tab.path;
    const tabColor = tab.color;
    // The swatch at full strength swamped the card, so the fill is the same hue at half value.
    const fill = tabColor && darken(tabColor, 0.5);
    const filled = isActive && !!fill;
    const activeBg = fill || "var(--theme-bg-surface)";
    const inactiveBg = "rgba(255, 255, 255, 0.035)";
    // Only ever true for a workspace with nothing running -- one with terminals resolves
    // to its chips instead, and they carry their own ring.
    const wsSelected = selectedWorkspaces.includes(tab.path);
    return (
      <div
        key={tab.path}
        data-tab-path={tab.path}
        data-tab-group={isPinned ? "pinned" : (groupKey(tab, groups) ?? "tab")}
        data-hint-primary=""
        draggable
        onDragStart={(e) => handleDragStart(e, tab.path)}
        onDragEnd={handleDragEnd}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setColorMenu({ x: e.clientX, y: e.clientY, paths: [tab.path], color: tab.color, tab, isPinned });
        }}
        className="group relative rounded-md transition-colors cursor-pointer mb-2 mx-1 p-2"
        style={{
          background: isActive ? activeBg : inactiveBg,
          opacity: isDragging ? 0.4 : 1,
          // Transparent, never unset: transition-colors needs an outline-color to interpolate.
          outline: "1px solid transparent",
          boxShadow: filled ? "0 1px 3px rgba(0, 0, 0, 0.35)" : undefined,
          ...(filled ? onFill(fill!) : {}),
        }}
        onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = tabColor ? withAlpha(tabColor, 0.1) : "var(--theme-bg-hover)"; }}
        onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = inactiveBg; }}
        onClick={(e) => {
          // Chips stopPropagation, so a modifier-click that reaches the row is aimed at
          // the workspace itself.
          if (e.metaKey || e.ctrlKey) {
            toggleWorkspace(tab.path);
            return;
          }
          onTabClick(tab);
        }}
        title={`${tab.path}\n⌘-click to select`}
      >
        {isActive && (
          <span
            aria-hidden
            className="animate-tab-land pointer-events-none absolute inset-0 rounded-md"
          />
        )}
        {wsSelected && (
          <span
            aria-hidden
            className="pointer-events-none absolute rounded-full"
            style={{ left: 3, top: "50%", marginTop: -2, width: 4, height: 4, background: "var(--theme-accent)" }}
          />
        )}
        {renderRow(tab, index, isPinned)}
        <AnimatedChipList
          chips={[...(pr ? [{ id: `pr:${pr.number}`, isPr: true as const }] : []), ...terms, ...webs, ...panels]}
          renderChip={(c) =>
            "isPr" in c
              ? renderPr(tab.path)
              : "sessionId" in c
                ? renderTerminal(tab.path, c, terms.indexOf(c))
                : "mode" in c
                  ? renderPanel(tab.path, c)
                  : renderWeb(tab.path, c)
          }
        />
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full" data-hint-group="workspaces">
      <div
        ref={listRef}
        className="relative flex-1 overflow-y-auto px-1 py-1"
        // Rows carry mb-2, so the gaps between them are not rows. Without a
        // preventDefault here those gaps read as "no drop": the drag cancels and
        // releasing over one fires no drop event at all.
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      >
        {pinned.length > 0 && (
          <>
            <button
              data-hint-group="sidebar-chrome"
              onClick={() => togglePinnedSection(previewPinned.some((t) => chipped.has(t.path)))}
              title="Toggle pinned (⌘0)"
              className="flex items-center gap-1 w-full px-2 py-1 rounded-md cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
              style={{ color: "var(--theme-fg-faint)" }}
            >
              <StackCaret open={!pinnedCollapsed} chips={pinnedCollapsed && !pinnedChippedCollapsed} size={11} />
              <span className="text-[10px] font-medium uppercase tracking-wide">Pinned</span>
              <CountBadge
                count={pinnedPartial ? shownPinned.length : pinned.length}
                of={pinnedPartial ? pinned.length : undefined}
              />
              {pinnedCollapsed && (
                <StatusBadge
                  summary={termSummary(
                    previewPinned.filter((t) => !shownPinned.includes(t)).map((t) => t.path)
                  )}
                  where="pinned workspaces"
                />
              )}
            </button>
            <div
              className={`grid ${animate ? "transition-[grid-template-rows] duration-200 ease-out" : ""} ${shownPinned.length === 0 ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`}
            >
              {/* Only clip while the collapse runs, or while collapsed. At rest the
                  active card's outline draws outside its box, and clipping crops
                  it off the first row (same reason as AnimatedChipList). */}
              <div className={`min-w-0 ${animate || shownPinned.length === 0 ? "overflow-hidden" : ""}`}>
                {shownPinned.map((tab) => renderWorkspace(tab, numbered.indexOf(tab), true))}
              </div>
            </div>
          </>
        )}
        {pinned.length > 0 && tabs.length > 0 && (
          <div className="mx-2 mt-0 mb-2 h-px" style={{ background: "var(--theme-border)" }} />
        )}
        <OrphanedWorkspaces orphans={orphanedWorkspaces} onOpen={onOpenOrphan} onClose={onCloseOrphan} />
        {previewGroups.map((g) => {
          const collapsed = collapsedGroups.includes(g.name);
          const shown = shownRows(g.name, g.rows);
          const partial = shown.length > 0 && shown.length < g.rows.length;
          const color = sharedColor(g.rows);
          return (
            <React.Fragment key={g.name}>
              {/* A div, not a button like Pinned — the remove control nests inside it. */}
              <div
                data-hint-group="workspace-group"
                onClick={() => toggleGroup(g.name, g.rows.some((t) => chipped.has(t.path)))}
                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOverGroup(g.name); }}
                // dragleave also fires moving onto the caret/label, so ignore the
                // ones that never actually left the header.
                onDragLeave={(e) => {
                  if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                  setOverGroup((n) => (n === g.name ? null : n));
                }}
                onDrop={handleGroupDrop(g.name)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setColorMenu({
                    x: e.clientX,
                    y: e.clientY,
                    paths: g.rows.map((t) => t.path),
                    color,
                    group: g.name,
                  });
                }}
                title={`Toggle ${g.name}`}
                className={`group/hdr flex items-center gap-1 w-full px-2 py-1 rounded-md cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)] ${color ? "" : "bg-black"}`}
                style={{
                  color: color ?? "var(--theme-fg-faint)",
                  background: overGroup === g.name ? "var(--theme-bg-hover)" : undefined,
                }}
              >
                <StackCaret open={!collapsed} chips={collapsed && !chippedCollapsed.includes(g.name)} size={11} />
                <span className="text-[10px] font-medium uppercase tracking-wide truncate">{g.name}</span>
                <CountBadge
                  count={partial ? shown.length : g.rows.length}
                  of={partial ? g.rows.length : undefined}
                  color={color}
                />
                {/* Wrapper owns the right-alignment, so the ✕ stays put whether or
                    not the badge is there to push it. */}
                <span className="ml-auto flex items-center gap-1 flex-shrink-0">
                  {run?.group === g.name && (
                    <span
                      title={
                        run.alerts.length
                          ? `${run.alerts.length} lane${run.alerts.length > 1 ? "s" : ""} waiting on you`
                          : `${Object.values(run.lanes).filter((l) => l.state === "running").length} lanes running`
                      }
                      onClick={(e) => { e.stopPropagation(); setAgentsGroup(g.name); openAgents(); }}
                      className={`px-1 rounded text-[9px] cursor-pointer ${run.alerts.length ? "" : "terminal-pulse"}`}
                      style={{
                        background: run.alerts.length ? "var(--theme-warning, #e5c07b)" : "var(--theme-success, #98c379)",
                        color: "var(--theme-bg)",
                      }}
                    >
                      {run.alerts.length || Object.values(run.lanes).filter((l) => l.state === "running").length}
                    </span>
                  )}
                  {/* Only what the collapse actually hid — a surviving card shows
                      its own chips, so summarizing it here would double up. */}
                  {collapsed && (
                    <StatusBadge
                      summary={termSummary(
                        g.rows.filter((t) => !shown.includes(t)).map((t) => t.path)
                      )}
                      where={g.name}
                    />
                  )}
                  <button
                    data-hint-group="row-controls"
                    onClick={(e) => { e.stopPropagation(); onGroupRemove(g.name); }}
                    title={`Remove group ${g.name}`}
                    className="flex-shrink-0 cursor-pointer opacity-0 transition-opacity group-hover/hdr:opacity-100"
                  >
                    <XIcon size={10} weight="bold" />
                  </button>
                </span>
              </div>
              {/* 0fr only when nothing survived: a group still drawing a chipped card
                  has to stay measured, or the rail collapses out from under it. */}
              <div
                className={`grid mb-2 ${animate ? "transition-[grid-template-rows] duration-200 ease-out" : ""} ${shown.length === 0 ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`}
              >
                {/* The rail is what says these rows belong to the header — ungrouped
                    rows below start at the panel edge. last-child:mb-0 keeps it from
                    overshooting into the next section's header. ml centers the
                    rail on the caret's bottom vertex: px-2 (6px at the 75% root
                    font-size) + half of StackCaret size={11}, less half the rail.
                    pl = that ml + px-1 + the rail's width, less the card's mx-1,
                    so the rail's right gutter matches its left, and py is that
                    same 12.5px. */}
                <div
                  className={`relative min-w-0 ml-[9.5px] ${animate || shown.length === 0 ? "overflow-hidden" : ""}`}
                >
                  <span
                    aria-hidden
                    className="absolute inset-y-0 left-0 w-[4px] rounded-full"
                    style={{ background: color ? withAlpha(color, 0.5) : "var(--theme-border)" }}
                  />
                  {/* Padding here, not on the grid item: border-box floors that box at
                      its padding, so the 0fr collapse would leave 25px behind. */}
                  <div className="pl-[13.5px] py-[12.5px] [&>*:last-child>*>*]:mb-0">
                    <GroupRows
                      rows={shown}
                      members={g.rows}
                      render={(tab) => renderWorkspace(tab, numbered.indexOf(tab), false)}
                    />
                  </div>
                </div>
              </div>
            </React.Fragment>
          );
        })}
        {previewUngrouped.map((tab) => renderWorkspace(tab, numbered.indexOf(tab), false))}
        {pinned.length === 0 && tabs.length === 0 && (
          <div className="px-3 py-2 text-xs" style={{ color: "var(--theme-fg-faint)" }}>
            No workspaces
          </div>
        )}
        <span
          ref={dotRef}
          aria-hidden
          className="pointer-events-none absolute left-0 top-0 flex"
          style={{ color: "#fff", opacity: 0 }}
        >
          <BarbCaret size={11} />
        </span>
      </div>
      <TerminalSendBar />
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
          {"group" in colorMenu && (
            <>
              <button
                onClick={() => {
                  setAgentsGroup(colorMenu.group);
                  openAgents();
                  setColorMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-[var(--theme-bg-hover)]"
                style={{ color: "var(--theme-fg)" }}
              >
                <FlowArrowIcon size={14} style={{ color: "var(--theme-fg-muted)" }} className="flex-shrink-0" />
                <span>Agent manager</span>
              </button>
              <div className="my-1" style={{ borderTop: "1px solid var(--theme-border)" }} />
            </>
          )}
          {"tab" in colorMenu && (
            <>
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
            </>
          )}
          <div className="text-[10px] mb-1.5 px-3" style={{ color: "var(--theme-fg-faint)" }}>
            {"group" in colorMenu ? `${colorMenu.group} color` : "Tab color"}
          </div>
          <div className="flex items-center gap-1.5 px-3 pb-1">
            {TAB_COLORS.map((c) => {
              const selected = colorMenu.color === c.value;
              return (
                <button
                  key={c.value}
                  onClick={() => {
                    onTabColorChange(colorMenu.paths, c.value);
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
                onTabColorChange(colorMenu.paths, null);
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
