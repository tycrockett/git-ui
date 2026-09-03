export type PaneAction =
  | "split-left"
  | "split-right"
  | "move-left"
  | "move-right"
  | "focus-left"
  | "focus-right"
  | "reorder-left"
  | "reorder-right"
  | "rotate"
  | "equalize"
  | "maximize";

// Structural subset of EditorColumns so this stays importable from plain node.
export type PaneState = {
  groups: { id: string; tabs: unknown[]; activeIndex: number }[];
  activeGroupId: string;
};

export type PaneCursor = { groupIndex: number; tabIndex: number; tabCount: number };

export function cursor(state: PaneState): PaneCursor | null {
  const groupIndex = state.groups.findIndex((g) => g.id === state.activeGroupId);
  if (groupIndex < 0) return null;
  const group = state.groups[groupIndex];
  if (group.activeIndex < 0 || group.activeIndex >= group.tabs.length) return null;
  return { groupIndex, tabIndex: group.activeIndex, tabCount: group.tabs.length };
}

export function adjacentGroupIndex(state: PaneState, dir: -1 | 1): number {
  const c = cursor(state);
  if (!c) return -1;
  const next = c.groupIndex + dir;
  return next >= 0 && next < state.groups.length ? next : -1;
}

export function adjacentTabIndex(state: PaneState, dir: -1 | 1): number {
  const c = cursor(state);
  if (!c) return -1;
  const next = c.tabIndex + dir;
  return next >= 0 && next < c.tabCount ? next : -1;
}

export function isAvailable(state: PaneState, action: PaneAction): boolean {
  const c = cursor(state);
  if (!c) return false;
  switch (action) {
    case "split-left":
    case "split-right":
      return c.tabCount > 1;
    case "move-left":
    case "focus-left":
      return adjacentGroupIndex(state, -1) >= 0;
    case "move-right":
    case "focus-right":
      return adjacentGroupIndex(state, 1) >= 0;
    case "reorder-left":
      return adjacentTabIndex(state, -1) >= 0;
    case "reorder-right":
      return adjacentTabIndex(state, 1) >= 0;
    case "rotate":
    case "equalize":
    case "maximize":
      return state.groups.length > 1;
  }
}

export function equalWidths(state: PaneState): Record<string, number> {
  const frac = 1 / Math.max(state.groups.length, 1);
  return Object.fromEntries(state.groups.map((g) => [g.id, frac]));
}

// ponytail: fixed cycle stops, not tunables — make them a setting if anyone asks.
export const MAXIMIZE_STEPS = [0.75, 0.3];

// null in starts the cycle, null out means restore the widths it replaced.
export function nextMaximizeStep(step: number | null): number | null {
  const next = step === null ? 0 : step + 1;
  return next < MAXIMIZE_STEPS.length ? next : null;
}

export function maximizedWidths(state: PaneState, fraction: number): Record<string, number> {
  const n = state.groups.length;
  if (n < 2) return equalWidths(state);
  const rest = (1 - fraction) / (n - 1);
  return Object.fromEntries(
    state.groups.map((g) => [g.id, g.id === state.activeGroupId ? fraction : rest])
  );
}
