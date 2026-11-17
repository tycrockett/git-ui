export type WorkspaceAction =
  | "move-up"
  | "move-down"
  | "prev"
  | "next"
  | "pin"
  | "hide"
  | "group"
  | "close";

// Structural subset of Tab so this stays importable from plain node.
export type WorkspaceTab = { path: string; hidden?: boolean; group?: string; home?: boolean };

// Generic over the tab so callers holding a richer `Tab` get one back — the
// apply* helpers only reorder and spread, they never build a tab from scratch.
export type WorkspaceState<T extends WorkspaceTab = WorkspaceTab> = {
  tabs: T[];
  pinned: T[];
  directory: string;
  groups?: string[];
};

export type WorkspaceLists<T extends WorkspaceTab = WorkspaceTab> = { tabs: T[]; pinned: T[] };

export type WorkspaceCursor = { list: "pinned" | "tabs"; index: number; count: number };

const shown = <T extends WorkspaceTab>(list: T[]): T[] => list.filter((t) => !t.hidden);

const lists = <T extends WorkspaceTab>(state: WorkspaceState<T>): WorkspaceLists<T> => ({
  tabs: state.tabs,
  pinned: state.pinned,
});

export function cursor(state: WorkspaceState): WorkspaceCursor | null {
  for (const list of ["pinned", "tabs"] as const) {
    const rows = shown(state[list]);
    const index = rows.findIndex((t) => t.path === state.directory);
    if (index >= 0) return { list, index, count: rows.length };
  }
  return null;
}

// The group a tab actually renders in. A name no longer in `groups` reads as
// ungrouped everywhere, so bucketing and drag scoping agree with what's on screen.
export const groupKey = (tab: WorkspaceTab, groups: string[] = []): string | undefined =>
  tab.group && groups.includes(tab.group) ? tab.group : undefined;

// A group's session lives in a hidden tab flagged `home`. Hidden already keeps it out
// of the rows, ⌘1-9, prev/next and the ⌘; overlay; the flag tells it from a tab the
// user hid themselves. A home whose group is gone reads as a plain hidden tab.
export const groupHomeOf = <T extends WorkspaceTab>(tabs: T[], group: string, groups: string[]): T | undefined =>
  tabs.find((t) => t.home && t.hidden && groupKey(t, groups) === group);

// Cut worktrees are named <project>--<slice>, so when the members are a cut of one
// <project> that is the branch they were cut from: the group's branch. A member that
// is the root itself counts too, but at least one must be a slice, or a lone tab would
// be taken for the root and swallowed. Anything else gets the group's name as a branch.
export function groupBranchFor(group: string, memberBranches: string[]): string {
  const roots = new Set(memberBranches.map((b) => b.split("--")[0]));
  if (roots.size === 1 && memberBranches.some((b) => b.includes("--"))) return [...roots][0];
  const slug = group
    .toLowerCase()
    .replace(/[^a-z0-9._/-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-./]+|[-./]+$/g, "");
  return slug || "group";
}

// A group may span repos, but its branch can sit in only one: the home goes in the repo
// most members are in, a tie going to the repo whose member comes first in the strip.
// `memberRepos` is each member's main repo path, in strip order.
export function chooseHomeRepo(memberRepos: string[]): string {
  const counts = new Map<string, number>();
  for (const r of memberRepos) counts.set(r, (counts.get(r) ?? 0) + 1);
  let best = memberRepos[0];
  for (const [repo, n] of counts) if (n > counts.get(best)!) best = repo;
  return best;
}

// Makes `home.path` the group's home: an existing tab at that path keeps its name and
// color and takes the flags, otherwise `home` is appended. Regrouped so the stored
// order still matches the drawn one.
export function withGroupHome<T extends WorkspaceTab>(tabs: T[], groups: string[], group: string, home: T): T[] {
  const existing = tabs.find((t) => t.path === home.path);
  const flagged = { ...(existing ?? home), group, hidden: true, home: true };
  return regroup([...tabs.filter((t) => t.path !== home.path), flagged], groups);
}

// The rows the active one can trade places with. Scoped to its group, because the
// strip draws tabs bucketed — swapping across a boundary would move nothing.
function cohort<T extends WorkspaceTab>(
  state: WorkspaceState<T>
): { rows: T[]; index: number } | null {
  const c = cursor(state);
  if (!c) return null;
  const rows = shown(state[c.list]);
  if (c.list === "pinned") return { rows, index: c.index };
  const key = groupKey(rows[c.index], state.groups);
  const mine = rows.filter((t) => groupKey(t, state.groups) === key);
  return { rows: mine, index: mine.findIndex((t) => t.path === state.directory) };
}

// Pinned rows render above the regular ones, so prev/next walks them as one strip.
export function flatVisible(state: WorkspaceState): WorkspaceTab[] {
  return [...shown(state.pinned), ...shown(state.tabs)];
}

export function neighborPath(state: WorkspaceState, dir: -1 | 1): string | null {
  const flat = flatVisible(state);
  const at = flat.findIndex((t) => t.path === state.directory);
  if (at < 0) return null;
  return flat[at + dir]?.path ?? null;
}

export function activeTab<T extends WorkspaceTab>(state: WorkspaceState<T>): T | null {
  const c = cursor(state);
  return c ? shown(state[c.list])[c.index] : null;
}

export function isAvailable(state: WorkspaceState, action: WorkspaceAction): boolean {
  const c = cursor(state);
  if (!c) return false;
  const co = cohort(state);
  switch (action) {
    case "move-up":
      return !!co && co.index > 0;
    case "move-down":
      return !!co && co.index < co.rows.length - 1;
    case "prev":
      return neighborPath(state, -1) !== null;
    case "next":
      return neighborPath(state, 1) !== null;
    case "group":
      return (state.groups?.length ?? 0) > 0 && c.list === "tabs";
    case "pin":
    case "hide":
    case "close":
      return true;
  }
}

export type WorkspaceBuckets<T extends WorkspaceTab = WorkspaceTab> = {
  groups: { name: string; rows: T[] }[];
  ungrouped: T[];
};

// A tab naming a group that no longer exists falls back to ungrouped rather than
// disappearing — same self-healing idea as the pinned/tabs de-dupe on load.
export function bucketByGroup<T extends WorkspaceTab>(
  tabs: T[],
  groups: string[]
): WorkspaceBuckets<T> {
  return {
    groups: groups.map((name) => ({
      name,
      rows: tabs.filter((t) => groupKey(t, groups) === name),
    })),
    ungrouped: tabs.filter((t) => !groupKey(t, groups)),
  };
}

// The stored order has to match the rendered order, because ⌘1-9 numbers tabs by
// their index in the flat array while the strip draws them grouped.
export function flattenBuckets<T extends WorkspaceTab>(b: WorkspaceBuckets<T>): T[] {
  return [...b.groups.flatMap((g) => g.rows), ...b.ungrouped];
}

export function regroup<T extends WorkspaceTab>(tabs: T[], groups: string[]): T[] {
  return flattenBuckets(bucketByGroup(tabs, groups));
}

// The rows ⌘1-9 numbers: what you can actually see, so ⌘1 is always the top row.
// One ordinal for both the badge and the keybinding, or the two drift apart.
// `pinned` is the visible pinned rows, numbered first because the panel paints them
// first. They collapse on their own flags, so the caller filters them, not `keep`.
// `keep` is the row a collapsed group still draws — a card with a chip list under
// it survives the collapse, so it keeps its slot too. It takes the group name
// because folding those cards away is per-group.
export function numberedRows<T extends WorkspaceTab>(
  pinned: T[],
  buckets: WorkspaceBuckets<T>,
  collapsed: string[],
  keep: (tab: T, group: string) => boolean = () => false
): T[] {
  return [
    ...pinned,
    ...buckets.groups.flatMap((g) =>
      collapsed.includes(g.name) ? g.rows.filter((t) => keep(t, g.name)) : g.rows
    ),
    ...buckets.ungrouped,
  ];
}

// ⌘; G walks the active tab through the groups and then back out to ungrouped.
export function applyGroup<T extends WorkspaceTab>(state: WorkspaceState<T>): WorkspaceLists<T> {
  const groups = state.groups || [];
  const current = state.tabs.find((t) => t.path === state.directory);
  if (!current || groups.length === 0) return lists(state);
  const next = groups[groups.indexOf(current.group ?? "") + 1];
  const moved = state.tabs.map((t) => {
    if (t.path !== state.directory) return t;
    if (!next) {
      const { group: _omit, ...rest } = t;
      return rest as T;
    }
    return { ...t, group: next };
  });
  return { tabs: regroup(moved, groups), pinned: state.pinned };
}

// Swaps with the adjacent *visible* row at its real array index, so hidden
// entries keep their place instead of being shunted to the tail on every move.
export function applyMove<T extends WorkspaceTab>(
  state: WorkspaceState<T>,
  dir: -1 | 1
): WorkspaceLists<T> {
  const c = cursor(state);
  const co = cohort(state);
  if (!c || !co) return lists(state);
  const list = state[c.list];
  const target = co.rows[co.index + dir];
  if (!target) return lists(state);
  const from = list.findIndex((t) => t.path === state.directory);
  const to = list.findIndex((t) => t.path === target.path);
  const next = [...list];
  next[from] = list[to];
  next[to] = list[from];
  return c.list === "pinned"
    ? { tabs: state.tabs, pinned: next }
    : { tabs: next, pinned: state.pinned };
}

export function applyPin<T extends WorkspaceTab>(state: WorkspaceState<T>): WorkspaceLists<T> {
  const c = cursor(state);
  if (!c) return lists(state);
  const path = state.directory;
  const moved = state[c.list].find((t) => t.path === path)!;
  const tabs = state.tabs.filter((t) => t.path !== path);
  const pinned = state.pinned.filter((t) => t.path !== path);
  // Filter both sides before appending — a path lives in one list or the other.
  // Unpinning appends, so regroup to land the tab back beside its group.
  return c.list === "pinned"
    ? { tabs: regroup([...tabs, moved], state.groups || []), pinned }
    : { tabs, pinned: [...pinned, moved] };
}

export function applyHide<T extends WorkspaceTab>(state: WorkspaceState<T>): WorkspaceLists<T> {
  const flag = (t: T): T =>
    t.path === state.directory ? { ...t, hidden: true } : t;
  return { tabs: state.tabs.map(flag), pinned: state.pinned.map(flag) };
}

export function keepsOverlayOpen(action: WorkspaceAction): boolean {
  return action.startsWith("move-") || action === "group";
}
