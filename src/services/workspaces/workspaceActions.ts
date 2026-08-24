export type WorkspaceAction =
  | "move-up"
  | "move-down"
  | "prev"
  | "next"
  | "pin"
  | "hide"
  | "close";

// Structural subset of Tab so this stays importable from plain node.
export type WorkspaceTab = { path: string; hidden?: boolean };

// Generic over the tab so callers holding a richer `Tab` get one back — the
// apply* helpers only reorder and spread, they never build a tab from scratch.
export type WorkspaceState<T extends WorkspaceTab = WorkspaceTab> = {
  tabs: T[];
  pinned: T[];
  directory: string;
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
  switch (action) {
    case "move-up":
      return c.index > 0;
    case "move-down":
      return c.index < c.count - 1;
    case "prev":
      return neighborPath(state, -1) !== null;
    case "next":
      return neighborPath(state, 1) !== null;
    case "pin":
    case "hide":
    case "close":
      return true;
  }
}

// Swaps with the adjacent *visible* row at its real array index, so hidden
// entries keep their place instead of being shunted to the tail on every move.
export function applyMove<T extends WorkspaceTab>(
  state: WorkspaceState<T>,
  dir: -1 | 1
): WorkspaceLists<T> {
  const c = cursor(state);
  if (!c) return lists(state);
  const list = state[c.list];
  const target = shown(list)[c.index + dir];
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
  return c.list === "pinned"
    ? { tabs: [...tabs, moved], pinned }
    : { tabs, pinned: [...pinned, moved] };
}

export function applyHide<T extends WorkspaceTab>(state: WorkspaceState<T>): WorkspaceLists<T> {
  const flag = (t: T): T =>
    t.path === state.directory ? { ...t, hidden: true } : t;
  return { tabs: state.tabs.map(flag), pinned: state.pinned.map(flag) };
}

export function keepsOverlayOpen(action: WorkspaceAction): boolean {
  return action.startsWith("move-");
}
