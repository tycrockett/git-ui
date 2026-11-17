import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { XIcon, TreeStructureIcon, PushPinIcon, PushPinSlashIcon, TerminalIcon, GlobeIcon, GithubLogoIcon, EyeSlashIcon, SkullIcon, LightningIcon, ClockIcon, CrownSimpleIcon, SpinnerIcon, PlusIcon, LockSimpleIcon, LockSimpleOpenIcon, CopyIcon } from "@phosphor-icons/react";
import type { Tab, BranchStatus } from "../../types/app";
import { getWorktreeContext } from "../../services/git/gitWorktreeOperations";
import { getRepoName } from "../../services/git/gitRepositoryOperations";
import { prBadge, type PrBadge } from "../../services/git/prStatus";
import type { PrInfo } from "../../services/git/gitUtils";
import { TerminalSendBar } from "./TerminalSendBar";
import { TerminalChip } from "./TerminalChip";
import { PulseDots, WAITING_CYAN } from "../PulseDots";
import { FleetRow } from "./FleetRow";
import { composeRequestAtom, hubTargetsAtom } from "../../stores/fleetStore";
import {
  pendingSendsAtom,
  selectedWorkspacesAtom,
  toggleWorkspaceAtom,
} from "../../stores/terminalSendStore";
import { terminalsByWorkspaceAtom, webTabsByWorkspaceAtom, panelTabsByWorkspaceAtom, chippedWorkspacesAtom, terminalStatusAtom, activeChipAtom, termBg, liveColumnsDirAtom, FLEET_DIR, type WorkspaceTerminal, type WorkspaceWeb, type WorkspacePanel, type TermStatus } from "../../stores/editorStore";
import { webTabLabel, PANEL_ICONS } from "../Editor/EditorGroup";
import { collapsedGroupsAtom, chippedCollapsedAtom, homeOnlyGroupsAtom, lockedGroupsAtom, toggleGroupLockAtom, pinnedLockedAtom, pinnedCollapsedAtom, pinnedChippedCollapsedAtom, toggleGroupCollapsedAtom, togglePinnedSectionAtom, collapseTickAtom } from "../../stores/searchStore";
import { startingGroupsAtom } from "../../stores/groupSessionStore";
import { bucketByGroup, groupKey, numberedRows } from "../../services/workspaces/workspaceActions";
import { darken } from "../../stores/themeStore";
import { BranchStatusIndicator } from "./BranchStatusIndicator";
import { splitBranch } from "./splitBranch";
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

const groupGradient = <T extends { color?: string }>(rows: T[]): string | undefined =>
  sharedColor(rows) !== undefined || !rows.some((r) => r.color)
    ? undefined
    : `linear-gradient(to right, ${rows.map((r) => withAlpha(r.color ?? "#ffffff", 0.18)).join(", ")})`;

// background-image can't transition, so the new layer fades in while the old one fades out — both are translucent, so the old one must reach 0 before it's dropped.
const GradientFade = ({ bg }: { bg?: string }) => {
  const [shown, setShown] = useState(bg);
  const [prev, setPrev] = useState<string | undefined>();
  if (shown !== bg) {
    setPrev(shown);
    setShown(bg);
  }
  const layer = "absolute inset-0 rounded-[inherit] pointer-events-none -z-10";
  const done = () => setPrev(undefined);
  return (
    <>
      {prev && (
        <span
          key={`prev:${prev}`}
          aria-hidden
          className={layer}
          style={{ background: prev, animation: "gradientFade 200ms ease-out reverse forwards" }}
          onAnimationEnd={done}
        />
      )}
      {bg && (
        <span key={bg} aria-hidden className={layer} style={{ background: bg, animation: "gradientFade 200ms ease-out" }} onAnimationEnd={done} />
      )}
    </>
  );
};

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

// One per send waiting on a terminal to reach its prompt, listed under that terminal.
type QueuedChip = { id: string; queued: string };

type Chip = WorkspaceTerminal | WorkspaceWeb | WorkspacePanel | PrChip | QueuedChip;

// GitHub's own greens, not the theme's, so the badge reads as "this is GitHub"
// the way the web chip's blue reads as "this is a browser" — and either way it
// stays outside termBg's range so it never looks like a terminal status.
const FOLDER_EASE = "200ms var(--ease-spring-soft, ease-out)";

const FolderGlyph = ({ open }: { open: boolean }) => (
  <svg width={14} height={14} viewBox="0 0 16 16" overflow="visible" stroke="currentColor" fill="currentColor" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0">
    <path
      d="M1.5 13V4a1 1 0 0 1 1-1h4L8 5h5a1 1 0 0 1 1 1v7"
      style={{ fillOpacity: open ? 0.45 : 1, transition: `fill-opacity ${FOLDER_EASE}` }}
    />
    <rect
      x={1.5}
      y={5}
      width={13}
      height={8.5}
      rx={1}
      style={{
        transformBox: "view-box",
        transformOrigin: "1.5px 13.5px",
        transform: open ? "skewX(-18deg) scaleY(0.72)" : "none",
        transition: `transform ${FOLDER_EASE}`,
      }}
    />
  </svg>
);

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
      className={`ml-auto flex items-center justify-center flex-shrink-0 rounded-[3px] relative`}
      style={{ width: 12, height: 12, background: summary.needsInput ? WAITING_CYAN : termBg(summary.status), color: "var(--theme-bg)" }}
      title={`${summary.count} terminal${summary.count === 1 ? "" : "s"} in ${where}${summary.needsInput ? " — one is waiting for you" : ""}`}
    >
      <TerminalIcon size={9} weight="bold" />
      <PulseDots on={summary.status === "agent" || summary.needsInput} waiting={summary.needsInput} />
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
  // render: useAnimatedList orders by `rows`, which lacks the drag preview, so
  // reading the order off the hook would freeze every live reorder. It also decides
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

// ml centers the rail on the header caret's bottom vertex: px-2 (6px at the 75%
// root font-size) + half of StackCaret size={11}, less half the rail. pl = that
// ml + px-1 + the rail's width, less the card's mx-1, so the rail's right gutter
// matches its left, and py is that same 12.5px. The bar is placed by `place`.
const Rail: React.FC<{ color: string; bar: string; clip?: boolean; children: React.ReactNode }> = ({ color, bar, clip, children }) => (
  <div data-rail="" className={`relative min-w-0 ml-[7.5px] ${clip ? "overflow-hidden" : ""}`}>
    {/* Every rail's bar tracks the same card, so clipped to their tracks they read as one bar passing behind the gaps. */}
    <span aria-hidden data-rail-track="" className="absolute inset-y-0 left-0 w-[8px] rounded-full overflow-hidden" style={{ background: color }}>
      <span
        data-rail-bar=""
        className="absolute inset-x-0 rounded-full opacity-0"
        style={{ background: bar }}
      />
    </span>
    {/* Padding here, not on the grid item: border-box floors that box at
        its padding, so the 0fr collapse would leave 25px behind. */}
    <div className="pl-[15.5px] py-[12.5px] [&>*:last-child]:mb-0 [&>*:last-child>*>*]:mb-0">{children}</div>
  </div>
);

// One menu for a card and for the headers: the swatches write every path in it, only
// a card gets the pin/hide rows, and only a header gets Lock. Pinned's header has no
// swatches, just Lock.
type ColorMenu = { x: number; y: number; paths: string[]; color?: string } & (
  | { tab: Tab; isPinned: boolean }
  | { group: string }
  | { section: "pinned" }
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
  // Each group's session home (a hidden tab), keyed by group name.
  groupHomes?: Record<string, Tab>;
  onStartGroupSession?: (group: string) => void;
  onChipClick?: (workspacePath: string, tabId: string) => void;
  prsByPath?: Record<string, PrInfo>;
  statuses?: Record<string, BranchStatus>;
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
  groupHomes,
  onStartGroupSession,
  onChipClick,
  prsByPath,
  statuses,
}) => {
  const [dragPath, setDragPath] = useState<string | null>(null);
  const [overPath, setOverPath] = useState<string | null>(null);
  const [overGroup, setOverGroup] = useState<string | null>(null);
  const [worktreePaths, setWorktreePaths] = useState<Set<string>>(new Set());
  const [repoNames, setRepoNames] = useState<Record<string, string>>({});
  const [createdAt, setCreatedAt] = useState<Record<string, number>>({});
  const [colorMenu, setColorMenu] = useState<ColorMenu | null>(null);
  const hubTargets = useAtomValue(hubTargetsAtom);
  const requestCompose = useSetAtom(composeRequestAtom);
  const colorMenuRef = useRef<HTMLDivElement>(null);
  const [portMenu, setPortMenu] = useState<{ x: number; y: number; ports: string[] } | null>(null);
  const portMenuRef = useRef<HTMLDivElement>(null);
  const pinnedCollapsed = useAtomValue(pinnedCollapsedAtom);
  const pinnedChippedCollapsed = useAtomValue(pinnedChippedCollapsedAtom);
  const collapsedGroups = useAtomValue(collapsedGroupsAtom);
  const chippedCollapsed = useAtomValue(chippedCollapsedAtom);
  const homeOnlyGroups = useAtomValue(homeOnlyGroupsAtom);
  const [pinnedLocked, setPinnedLocked] = useAtom(pinnedLockedAtom);
  const lockedGroups = useAtomValue(lockedGroupsAtom);
  const toggleGroupLock = useSetAtom(toggleGroupLockAtom);
  const chipped = useAtomValue(chippedWorkspacesAtom);
  const startingGroups = useAtomValue(startingGroupsAtom);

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
  const pendingSends = useAtomValue(pendingSendsAtom);
  // settings.directory does not move for the fleet, so the workspace it came from stays lit.
  const onFleet = useAtomValue(liveColumnsDirAtom) === FLEET_DIR;
  const selectedWorkspaces = useAtomValue(selectedWorkspacesAtom);
  const toggleWorkspace = useSetAtom(toggleWorkspaceAtom);

  // Aggregate terminal state across a set of workspaces, for the indicator shown
  // on a collapsed section's header. Priority: agent > working > idle.
  const termSummary = (paths: string[]): TermSummary => {
    const terms = paths.flatMap((p) => terminalsByWs[p] ?? []);
    return {
      count: terms.length,
      status:
        terms.length === 0
          ? null
          : terms.some((t) => termStatus[t.sessionId]?.status === "agent")
            ? "agent"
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
        // Group homes too: the session row names its repo when the group spans several.
        [...tabs, ...pinned, ...Object.values(groupHomes ?? {})].map(async (tab) => {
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
  }, [tabs, pinned, groupHomes]);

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
  const barColor = [...pinned, ...tabs].find((t) => t.path === currentDirectory)?.color ?? "var(--theme-accent)";
  const dotRef = useRef<HTMLSpanElement>(null);
  const place = useCallback(() => {
    const dot = dotRef.current;
    const box = listRef.current;
    if (!dot || !box) return;
    const card = onFleet ? null : box.querySelector<HTMLElement>(`[data-rail] [data-tab-path="${CSS.escape(currentDirectory)}"]`);
    // The end cards of a rail stretch the bar over the rail's padding to its rounded end.
    let span: { top: number; bottom: number } | null = null;
    const rail = card?.offsetHeight ? card.closest<HTMLElement>("[data-rail]") : null;
    if (card && rail) {
      const r = card.getBoundingClientRect();
      const t = rail.querySelector<HTMLElement>(":scope > [data-rail-track]")!.getBoundingClientRect();
      const peers = [...rail.querySelectorAll<HTMLElement>("[data-tab-path]")].filter((el) => el.offsetHeight);
      span = { top: peers[0] === card ? t.top : r.top, bottom: peers[peers.length - 1] === card ? t.bottom : r.bottom };
    }
    box.querySelectorAll<HTMLElement>("[data-rail-track]").forEach((track) => {
      track.style.boxShadow = span && track.parentElement === rail ? "0 1px 3px rgba(0, 0, 0, 0.35)" : "";
      const bar = track.firstElementChild as HTMLElement | null;
      if (!bar) return;
      if (!span) {
        bar.style.opacity = "0";
        return;
      }
      const t = track.getBoundingClientRect();
      const top = span.top - t.top;
      const prev = bar.dataset.top === undefined ? top : Number(bar.dataset.top);
      const lead = "220ms var(--ease-spring-soft)";
      const trail = "380ms var(--ease-spring-soft) 60ms";
      // Leading edge runs ahead and the trailing one catches up, so the bar stretches like CycleDots' goo.
      bar.style.transition =
        top > prev ? `bottom ${lead}, top ${trail}, opacity 200ms`
        : top < prev ? `top ${lead}, bottom ${trail}, opacity 200ms`
        : `top ${lead}, bottom ${lead}, opacity 200ms`;
      bar.dataset.top = String(top);
      bar.style.top = `${top}px`;
      bar.style.bottom = `${t.bottom - span.bottom}px`;
      bar.style.opacity = "1";
    });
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
  }, [activeChip, currentDirectory, onFleet]);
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
  // ⌘2-9 numbers (⌘1 is Bolt) what's on screen, so a collapsed group's rows give up their
  // slots. Off the preview buckets, so the digits track a drag in flight.
  // A collapsed group still draws the cards with a chip list under them — they are
  // the panel's only live state — until that group's chips are folded away too.
  const survives = (tab: Tab, group: string) =>
    !chippedCollapsed.includes(group) && !homeOnlyGroups.includes(group) && chipped.has(tab.path);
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
    const isActive = currentDirectory === tab.path && !onFleet;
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
    const status = statuses?.[tab.path];
    const branch = status?.branch;
    const showBranch = branch && (isWorktree || (branch !== tab.name && branch !== repoName));
    return (
      <>
        <div
          className="relative flex items-center gap-2 pl-4 pr-1 pt-1"
          style={{
            color: isActive ? activeColor : inactiveColor,
            fontWeight: isActive ? 600 : undefined,
          }}
        >
          {/* Inner wrapper, not the padded row: the caret measures from its left
              edge and has to land in the same column as the chips below. */}
          <div data-chip-id={tab.path} className="flex items-center gap-2 min-w-0">
            <FolderGlyph open={isActive} />
            {isPinned && (
              <PushPinIcon
                size={11}
                weight="fill"
                className="flex-shrink-0"
                style={{ color: isActive ? activeColor : "var(--theme-fg-faint)" }}
              />
            )}
            <span className="truncate min-w-0 text-sm font-semibold">{tab.name}</span>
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
          <span className="relative flex-shrink-0 flex items-center justify-center" style={{ width: 18, height: 18 }}>
            {index >= 0 && index < 8 && (
              <span
                className={`pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] transition-opacity ${showClose ? "opacity-0" : "opacity-50 group-hover:opacity-0"}`}
                style={{ color: isActive ? "var(--row-fg, var(--theme-fg))" : "var(--theme-fg-muted)" }}
              >
                {"⌘"}{index + 2}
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
        {(status?.inGit || repoName || created) && (
          <div
            className="flex items-center gap-1.5 min-w-0 pl-4 pr-1 pb-1 text-[10px] leading-[14px]"
            style={{ color: "var(--row-fg-faint, var(--theme-fg-faint))", fontWeight: 400 }}
          >
            <BranchStatusIndicator status={status} />
            {repoName && <span className="truncate min-w-0 shrink-[1]">{repoName}</span>}
            {(showBranch || isWorktree) && <span className="flex-shrink-0">·</span>}
            {isWorktree && (
              <TreeStructureIcon size={10} className="flex-shrink-0" style={{ color: "var(--row-fg, #fbbf24)" }} />
            )}
            {showBranch && (
              <>
                <span className="flex min-w-0 shrink-[100]" title={branch}>
                  <span className="truncate min-w-0">{splitBranch(branch).head}</span>
                  <span className="flex-shrink-0">{splitBranch(branch).tail}</span>
                </span>
              </>
            )}
            {created && (
              <span
                className="flex-shrink-0"
                title={`Created ${new Date(created).toLocaleString()}`}
              >
                {(repoName || showBranch || isWorktree) && "· "}
                {formatAge(Date.now() - created)}
              </span>
            )}
          </div>
        )}
      </>
    );
  };

  const renderTerminal = (workspacePath: string, term: WorkspaceTerminal, i: number) => (
    <TerminalChip
      key={term.sessionId}
      term={term}
      index={i}
      onOpen={() => onChipClick?.(workspacePath, term.id)}
    />
  );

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
          className={`flex items-center justify-center flex-shrink-0 rounded-[3px] relative`}
          style={{ width: 12, height: 12, background: PR_BADGE_BG[badge], color: "var(--theme-bg)", "--pulse-color": PR_BADGE_BG[badge] } as React.CSSProperties}
        >
          <GithubLogoIcon size={9} weight="bold" />
          <PulseDots on={badge === "running"} />
        </span>
        <span className="truncate text-xs" style={{ color: "var(--chip-fg, var(--theme-fg-muted))" }}>
          #{pr.number} {pr.title}
        </span>
      </div>
    );
  };

  const renderQueued = (c: QueuedChip) => (
    <div data-chip-id={c.id} title={c.queued} className="flex items-center gap-1.5 w-full min-w-0 rounded-[3px]">
      <span
        className="flex items-center justify-center flex-shrink-0 rounded-[3px]"
        style={{ width: 12, height: 12, background: "var(--theme-accent)", color: "var(--theme-bg)" }}
      >
        <ClockIcon size={9} weight="bold" />
      </span>
      <span className="truncate text-xs" style={{ color: "var(--chip-fg, var(--theme-fg-muted))" }}>
        queued · {c.queued}
      </span>
    </div>
  );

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
    const isActive = currentDirectory === tab.path && !onFleet;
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
    const queued = terms.flatMap((t) => [t, ...(pendingSends[t.sessionId] ?? []).map((text, i) => ({ id: `queued:${t.sessionId}:${i}`, queued: text }))]);
    // Grouped by kind, terminals (each trailed by its queued sends) first.
    const chips: Chip[] = [...queued, ...(pr ? [{ id: `pr:${pr.number}`, isPr: true as const }] : []), ...webs, ...panels];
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
        className={`group relative rounded-md transition-colors cursor-pointer mb-2 mx-1 px-2 pt-2 ${chips.length ? "pb-2" : "pb-3"}`}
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
            style={tabColor ? ({ "--land-color": tabColor } as React.CSSProperties) : undefined}
          />
        )}
        {wsSelected && (
          <span
            aria-hidden
            className="pointer-events-none absolute rounded-full"
            style={{ right: 3, top: "50%", marginTop: -2, width: 4, height: 4, background: "var(--theme-accent)" }}
          />
        )}
        {renderRow(tab, index, isPinned)}
        <AnimatedChipList
          chips={chips}
          renderChip={(c) =>
            "isPr" in c
              ? renderPr(tab.path)
              : "queued" in c
                ? renderQueued(c)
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

  // The group's sessions, between its header and its tabs. Deliberately not a
  // workspace card: no data-tab-path, so it is never a drag slot, never numbered by
  // ⌘1-9 and never what the rail's caret tracks. Clicking it enters the home; with
  // no session running there, it starts one, and + starts another beside the rest.
  const renderGroupSession = (group: string, color: string | undefined, rows: Tab[]) => {
    const home = groupHomes?.[group];
    const terms = home ? terminalsByWs[home.path] || [] : [];
    const starting = startingGroups.includes(group);
    const isActive = !!home && currentDirectory === home.path && !onFleet;
    const branch = home ? statuses?.[home.path]?.branch : null;
    const idle = terms.length === 0;
    const repos = new Set([...rows, ...(home ? [home] : [])].map((t) => repoNames[t.path]).filter(Boolean));
    const spans = repos.size > 1 ? `\nSpans ${repos.size} repos (${[...repos].join(", ")})` : "";
    return (
      <div
        key="group-session"
        onClick={() => {
          if (starting) return;
          if (home && !idle) onTabClick(home);
          else onStartGroupSession?.(group);
        }}
        title={
          home
            ? `${group}'s session · ${home.path}${spans && `${spans}; its branch is in ${repoNames[home.path] ?? "the home's repo"}, the others are coordinated`}${idle ? "\nClick to start it" : ""}`
            : `Start ${group}'s session: an omp agent on the group branch that keeps the group's branches in sync${spans && `${spans}; the branch goes in the repo most tabs are in`}`
        }
        className={`group/sess relative rounded-md mb-2 mx-1 px-2 cursor-pointer transition-colors ${idle ? "py-1.5" : "pt-2 pb-2"}`}
        style={{
          background: isActive ? "var(--theme-bg-surface)" : "rgba(255, 255, 255, 0.035)",
          outline: `1px dashed ${color ? withAlpha(color, 0.45) : "var(--theme-border)"}`,
          outlineOffset: -1,
        }}
      >
        <div
          className="flex items-center gap-1.5 min-w-0 text-xs"
          style={{ color: idle ? "var(--theme-fg-faint)" : "var(--theme-fg-muted)" }}
        >
          {starting ? (
            <SpinnerIcon size={11} className="flex-shrink-0 animate-spin" />
          ) : (
            <CrownSimpleIcon size={11} weight="fill" className="flex-shrink-0" style={{ color: color ?? "var(--theme-accent)" }} />
          )}
          <span className="font-semibold flex-shrink-0">
            {starting ? "starting…" : idle ? "start session" : terms.length > 1 ? `${terms.length} sessions` : "session"}
          </span>
          {branch && (
            <span className="flex min-w-0 shrink-[100] text-[10px]" title={branch} style={{ color: "var(--theme-fg-faint)" }}>
              <span className="truncate min-w-0">{splitBranch(branch).head}</span>
              <span className="flex-shrink-0">{splitBranch(branch).tail}</span>
            </span>
          )}
          {!idle && !starting && (
            <button
              data-hint-group="row-controls"
              onClick={(e) => {
                e.stopPropagation();
                onStartGroupSession?.(group);
              }}
              title={`New session in ${group}`}
              className="ml-auto flex-shrink-0 cursor-pointer opacity-0 transition-opacity group-hover/sess:opacity-100"
            >
              <PlusIcon size={11} weight="bold" />
            </button>
          )}
        </div>
        {home && (
          <AnimatedChipList
            chips={terms}
            renderChip={(c) => ("sessionId" in c ? renderTerminal(home.path, c, terms.indexOf(c)) : null)}
          />
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full" data-hint-group="workspaces">
      {/* Outside the scroll container, like TerminalSendBar below it, or it scrolls away. */}
      <FleetRow>
        <AnimatedChipList
          chips={[...(terminalsByWs[FLEET_DIR] || []), ...(webTabsByWs[FLEET_DIR] || []), ...(panelTabsByWs[FLEET_DIR] || [])]}
          renderChip={(c) =>
            "sessionId" in c
              ? renderTerminal(FLEET_DIR, c, (terminalsByWs[FLEET_DIR] || []).indexOf(c))
              : "mode" in c
                ? renderPanel(FLEET_DIR, c)
                : "url" in c
                  ? renderWeb(FLEET_DIR, c)
                  : null
          }
        />
      </FleetRow>
      <div
        ref={listRef}
        className="relative flex-1 overflow-y-auto px-2 py-1"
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
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setColorMenu({ x: e.clientX, y: e.clientY, paths: [], section: "pinned" });
              }}
              title={`Toggle pinned (⌘0)${pinnedLocked ? " · locked: ⌘0 leaves it as it is" : ""}`}
              className="flex items-center gap-1 w-full px-2 py-4 rounded-md cursor-pointer transition-colors hover:!bg-[var(--theme-bg-hover)]"
              style={{ color: "#fff", background: "rgba(255, 255, 255, 0.035)", boxShadow: "0 1px 3px rgba(0, 0, 0, 0.35)" }}
            >
              <StackCaret open={!pinnedCollapsed} chips={pinnedCollapsed && !pinnedChippedCollapsed} size={11} />
              <span className="text-sm font-bold truncate">Pinned</span>
              {pinnedLocked && <LockSimpleIcon size={11} weight="bold" className="flex-shrink-0 opacity-70" />}
              <CountBadge
                count={pinnedPartial ? shownPinned.length : pinned.length}
                of={pinnedPartial ? pinned.length : undefined}
              />
              <span className="ml-auto flex items-center gap-1 flex-shrink-0">
                {pinnedCollapsed && (
                  <StatusBadge
                    summary={termSummary(
                      previewPinned.filter((t) => !shownPinned.includes(t)).map((t) => t.path)
                    )}
                    where="pinned workspaces"
                  />
                )}
              </span>
            </button>
            <div
              className={`grid ${animate ? "transition-[grid-template-rows,margin] duration-200 ease-out" : ""} ${shownPinned.length === 0 ? "grid-rows-[0fr] mt-0" : "grid-rows-[1fr] mt-1.5"}`}
            >
              {/* Only clip while the collapse runs, or while collapsed. At rest the
                  active card's outline draws outside its box, and clipping crops
                  it off the first row (same reason as AnimatedChipList). */}
              <div className={`min-w-0 ${animate || shownPinned.length === 0 ? "overflow-hidden" : ""}`}>
                <Rail color="#000" bar={barColor}>
                  {shownPinned.map((tab) => renderWorkspace(tab, numbered.indexOf(tab), true))}
                </Rail>
              </div>
            </div>
          </>
        )}
        {pinned.length > 0 && tabs.length > 0 && <div className="h-px mb-2" />}
        {previewGroups.map((g) => {
          const collapsed = collapsedGroups.includes(g.name);
          const shown = shownRows(g.name, g.rows);
          const partial = shown.length > 0 && shown.length < g.rows.length;
          const color = sharedColor(g.rows);
          // The session folds with the cards: it survives a collapse while it has
          // terminals, like a chipped card, folds at the ⌘0 cycle's second step, and is
          // all that shows in the session-only step.
          const home = groupHomes?.[g.name];
          const homeTerms = home ? (terminalsByWs[home.path] || []).length : 0;
          const homeOnly = homeOnlyGroups.includes(g.name);
          const locked = lockedGroups.includes(g.name);
          const sessionShown = homeOnly
            ? !!home
            : collapsed
              ? homeTerms > 0 && !chippedCollapsed.includes(g.name)
              : !!home || g.rows.length > 0;
          const open = shown.length > 0 || sessionShown;
          return (
            <React.Fragment key={g.name}>
              {/* A div, not a button like Pinned — the remove control nests inside it. */}
              <div
                data-hint-group="workspace-group"
                onClick={() => toggleGroup(g.name, homeTerms > 0 || g.rows.some((t) => chipped.has(t.path)), !!home)}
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
                title={`Toggle ${g.name}${locked ? " · locked: ⌘0 leaves it as it is" : ""}`}
                className="group/hdr relative isolate flex items-center gap-1 w-full px-2 py-4 rounded-md cursor-pointer transition-colors hover:!bg-[var(--theme-bg-hover)]"
                style={{
                  color: color ?? "#fff",
                  background: overGroup === g.name ? "var(--theme-bg-hover)" : "rgba(255, 255, 255, 0.035)",
                  boxShadow: "0 1px 3px rgba(0, 0, 0, 0.35)",
                }}
              >
                <GradientFade bg={groupGradient(g.rows)} />
                <StackCaret open={!collapsed} chips={collapsed && !chippedCollapsed.includes(g.name)} size={11} />
                <span className="text-sm font-bold truncate">{g.name}</span>
                {locked && <LockSimpleIcon size={11} weight="bold" className="flex-shrink-0 opacity-70" />}
                <CountBadge
                  count={partial ? shown.length : g.rows.length}
                  of={partial ? g.rows.length : undefined}
                  color={color}
                />
                {/* Wrapper owns the right-alignment, so the ✕ stays put whether or
                    not the badge is there to push it. */}
                <span className="ml-auto flex items-center gap-1 flex-shrink-0">
                  {/* Only what the collapse actually hid — a surviving card shows
                      its own chips, so summarizing it here would double up. */}
                  {collapsed && (
                    <StatusBadge
                      summary={termSummary([
                        ...g.rows.filter((t) => !shown.includes(t)).map((t) => t.path),
                        ...(home && !sessionShown ? [home.path] : []),
                      ])}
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
                className={`grid mb-2 ${animate ? "transition-[grid-template-rows,margin] duration-200 ease-out" : ""} ${open ? "grid-rows-[1fr] mt-1.5" : "grid-rows-[0fr] mt-0"}`}
              >
                <Rail
                  color={color ? withAlpha(color, 0.5) : "var(--theme-border)"}
                  bar={barColor}
                  clip={animate || !open}
                >
                  {sessionShown && renderGroupSession(g.name, color, g.rows)}
                  <GroupRows
                    rows={shown}
                    members={g.rows}
                    render={(tab) => renderWorkspace(tab, numbered.indexOf(tab), false)}
                  />
                </Rail>
              </div>
            </React.Fragment>
          );
        })}
        {previewUngrouped.length > 0 && (
          <Rail color="#000" bar={barColor}>
            {previewUngrouped.map((tab) => renderWorkspace(tab, numbered.indexOf(tab), false))}
          </Rail>
        )}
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
          {"tab" in colorMenu && (
            <>
              <button
                onClick={() => {
                  const path = colorMenu.tab.path;
                  const target = hubTargets.find((t) => t.kind === "workspace" && t.path === path);
                  if (target) requestCompose({ n: Date.now(), handle: target.handle, sessionId: target.members[0]?.sessionId ?? null });
                  setColorMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                style={{ color: "var(--theme-fg)" }}
              >
                <LightningIcon size={14} style={{ color: "var(--theme-fg-muted)" }} className="flex-shrink-0" />
                <span>Bolt</span>
              </button>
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
          {!("tab" in colorMenu) && (() => {
            const isLocked = "group" in colorMenu ? lockedGroups.includes(colorMenu.group) : pinnedLocked;
            return (
              <>
                {"group" in colorMenu && (
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(colorMenu.group);
                      setColorMenu(null);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                    style={{ color: "var(--theme-fg)" }}
                  >
                    <CopyIcon size={14} style={{ color: "var(--theme-fg-muted)" }} className="flex-shrink-0" />
                    <span>Copy Name</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    if ("group" in colorMenu) toggleGroupLock(colorMenu.group);
                    else setPinnedLocked(!pinnedLocked);
                    setColorMenu(null);
                  }}
                  title={`A locked ${"group" in colorMenu ? "group" : "Pinned"} keeps what it shows through ⌘0; clicking its header still changes it`}
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                  style={{ color: "var(--theme-fg)" }}
                >
                  {isLocked ? (
                    <LockSimpleOpenIcon size={14} style={{ color: "var(--theme-fg-muted)" }} className="flex-shrink-0" />
                  ) : (
                    <LockSimpleIcon size={14} style={{ color: "var(--theme-fg-muted)" }} className="flex-shrink-0" />
                  )}
                  <span>{isLocked ? "Unlock" : "Lock"}</span>
                </button>
                {"group" in colorMenu && <div className="my-1" style={{ borderTop: "1px solid var(--theme-border)" }} />}
              </>
            );
          })()}
          {!("section" in colorMenu) && (
          <>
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
          </>
          )}
        </div>
      )}
    </div>
  );
};
