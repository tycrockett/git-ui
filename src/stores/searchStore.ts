import { atom, getDefaultStore } from "jotai";
import { useEffect } from "react";
import { chippedWorkspacesAtom, sidebarVisibleAtom } from "./editorStore";
import { normalizeTab, settingsAtom } from "./directoryStore";
import { groupHomeOf } from "../services/workspaces/workspaceActions";

// --- Types ---

export type SearchMatch = {
  line: number;
  column: number;
  text: string;
  matchStart: number;
  matchEnd: number;
};

export type SearchFileResult = {
  filePath: string;
  matches: SearchMatch[];
  collapsed: boolean;
};

// --- Sidebar mode ---

export const sidebarModeAtom = atom<"files" | "search" | "workspaces">("workspaces");

export const toggleSearchPanelAtom = atom(null, (get, set) => {
  const mode = get(sidebarModeAtom);
  if (mode === "search") {
    set(sidebarModeAtom, "workspaces");
  } else {
    set(sidebarModeAtom, "search");
    // Ensure sidebar is visible
    if (!get(sidebarVisibleAtom)) {
      set(sidebarVisibleAtom, true);
    }
  }
});

// Whether the pinned-workspaces section in the WorkspacesPanel is collapsed.
export const pinnedCollapsedAtom = atom(false);

// Names of the collapsed tab groups. This and every collapse/lock atom below persist
// to workspace-collapse.json (initCollapseState).
export const collapsedGroupsAtom = atom<string[]>([]);

// The collapsed groups that also hide the cards drawing a chip list — step two of
// the ⌘0 cycle, and the header click's own middle step. Those rows are the only
// live state in the panel, so a plain collapse leaves them showing and this is what
// finally folds them away. Per group: a click folds one, ⌘0 folds them all.
export const chippedCollapsedAtom = atom<string[]>([]);

// Groups showing only their session card: step three of a header click, with every
// member card hidden, chipped or not. Always also in collapsedGroupsAtom, so whatever
// reads "collapsed" already hides the rows.
export const homeOnlyGroupsAtom = atom<string[]>([]);

// Groups ⌘0 leaves alone: only a click on the group's own header changes them.
export const lockedGroupsAtom = atom<string[]>([]);

export const toggleGroupLockAtom = atom(null, (get, set, name: string) => {
  const locked = get(lockedGroupsAtom);
  set(lockedGroupsAtom, locked.includes(name) ? locked.filter((g) => g !== name) : [...locked, name]);
});

// Bumped by every writer below, so the panel can arm its grid-rows transition in
// the SAME render that collapses. Armed a render later — an effect watching the
// collapse state — the height has already snapped and nothing is left to animate.
export const collapseTickAtom = atom(0);

// What the unlocked groups showed before the cycle started, so the last press restores
// only what the cycle itself closed. null = no cycle in flight.
const groupsBeforeCycleAtom = atom<{ collapsed: string[]; homeOnly: string[] } | null>(null);

// Pinned's own step two of the ⌘0 cycle — same job as chippedCollapsedAtom above.
export const pinnedChippedCollapsedAtom = atom(false);

// The groups ⌘0 moves.
const cycledGroupsAtom = atom((get) => {
  const locked = get(lockedGroupsAtom);
  return ((get(settingsAtom).groups || []) as string[]).filter((g) => !locked.includes(g));
});

// The cycled groups that have a session home: the ones step two shows as just their card.
const cycledHomesAtom = atom((get) => {
  const s = get(settingsAtom);
  const all: string[] = s.groups || [];
  const tabs = (s.tabs || []).map(normalizeTab);
  return get(cycledGroupsAtom).filter((g) => !!groupHomeOf(tabs, g, all));
});

// The steps ⌘0 walks: 0 open, 1 collapsed, 2 session cards only, 3 folded. Step two
// only exists while a cycled group has a home, and step three only for rows drawing a
// chip list (a home's session card included), or ⌘0 spends a press that shows nothing new.
const cycleStepsAtom = atom((get) => {
  const chips = get(chippedWorkspacesAtom);
  const s = get(settingsAtom);
  const rows = [...(s.pinned || []), ...(s.tabs || [])];
  const chipped = rows.some((t: any) =>
    typeof t === "string" ? chips.has(t) : (!t.hidden || t.home) && chips.has(t.path)
  );
  return [0, 1, ...(get(cycledHomesAtom).length ? [2] : []), ...(chipped ? [3] : [])];
});

// The one step both halves of the cycle ride on. Least-collapsed wins, so a hand toggle
// that pulled them apart can't cost a press that moves nothing — one ⌘0 always lands
// them on the same step. Anything that looks the same at steps one and two (Pinned,
// a group without a home) counts as two once collapsed, or it would hold the cycle at
// one forever. Clamped to a step that exists, so a fold left behind by the last chip
// closing still reads as somewhere the next press can leave. Locked groups and a
// locked Pinned don't count: one held open would pin the cycle at step 0 forever.
export const cycleStepAtom = atom((get) => {
  const pinLocked = get(pinnedLockedAtom);
  const pin = get(pinnedCollapsedAtom) ? (get(pinnedChippedCollapsedAtom) ? 3 : 2) : 0;
  const collapsed = get(collapsedGroupsAtom);
  const folded = get(chippedCollapsedAtom);
  const homeOnly = get(homeOnlyGroupsAtom);
  const homes = get(cycledHomesAtom);
  const groupSteps = get(cycledGroupsAtom).map((g) =>
    folded.includes(g) ? 3 : homeOnly.includes(g) ? 2 : collapsed.includes(g) ? (homes.includes(g) ? 1 : 2) : 0
  );
  const raw = Math.min(...(pinLocked ? [] : [pin]), ...groupSteps, 3);
  const lowest = groupSteps.length || !pinLocked ? raw : 0;
  return Math.max(...get(cycleStepsAtom).filter((s) => s <= lowest));
});

type Setter = (a: any, v?: any) => void;
const setPinnedStep = (set: Setter, step: number) => {
  set(pinnedCollapsedAtom, step > 0);
  set(pinnedChippedCollapsedAtom, step === 3);
};

// ⌘0 leaves a locked Pinned section as it is; its header click still changes it.
export const pinnedLockedAtom = atom(false);

// ⌘0 cycles pinned and the groups together: collapse keeping chipped cards, show only
// the groups' session cards, fold everything, restore. Off screen it only reveals —
// groups untouched, so it can't reopen ones closed by hand. Locked groups keep whatever
// they show: only the unlocked part of each list is rewritten. A locked Pinned is not
// touched at all, reveal included.
export const togglePinnedCollapsedAtom = atom(null, (get, set) => {
  const onWorkspaces = get(sidebarVisibleAtom) && get(sidebarModeAtom) === "workspaces";
  const pinLocked = get(pinnedLockedAtom);
  set(collapseTickAtom, (n) => n + 1);
  if (!onWorkspaces) {
    set(sidebarModeAtom, "workspaces");
    set(sidebarVisibleAtom, true);
    if (!pinLocked) setPinnedStep(set, 0);
    return;
  }
  const steps = get(cycleStepsAtom);
  const next = steps[(steps.indexOf(get(cycleStepAtom)) + 1) % steps.length];
  if (!pinLocked) setPinnedStep(set, next);
  const groups = get(cycledGroupsAtom);
  if (groups.length === 0) return;
  const locked = get(lockedGroupsAtom);
  const keep = (list: string[]) => list.filter((g) => locked.includes(g));
  const unlocked = (list: string[]) => list.filter((g) => !locked.includes(g));
  const collapsed = get(collapsedGroupsAtom);
  const folded = get(chippedCollapsedAtom);
  const homeOnly = get(homeOnlyGroupsAtom);
  if (next === 1) {
    // Already all-collapsed means there is nothing to restore to, and step 0 has to
    // expand everything rather than snap back to the same closed panel.
    if (!groups.every((g) => collapsed.includes(g)))
      set(groupsBeforeCycleAtom, { collapsed: unlocked(collapsed), homeOnly: unlocked(homeOnly) });
    set(collapsedGroupsAtom, [...keep(collapsed), ...groups]);
    set(chippedCollapsedAtom, keep(folded));
    set(homeOnlyGroupsAtom, keep(homeOnly));
  } else if (next === 2) {
    // Groups with a session show just its card; the rest look as they did at step one.
    const homes = get(cycledHomesAtom);
    set(collapsedGroupsAtom, [...keep(collapsed), ...groups]);
    set(chippedCollapsedAtom, keep(folded));
    set(homeOnlyGroupsAtom, [...keep(homeOnly), ...homes]);
  } else if (next === 3) {
    set(collapsedGroupsAtom, [...keep(collapsed), ...groups]);
    set(chippedCollapsedAtom, [...keep(folded), ...groups]);
    set(homeOnlyGroupsAtom, keep(homeOnly));
  } else {
    // null when header clicks reached this state without the cycle ever starting —
    // expanding everything is what the cycle's last press means anyway. Filtered
    // again: a group locked mid-cycle is no longer the cycle's to restore.
    const before = get(groupsBeforeCycleAtom);
    set(collapsedGroupsAtom, [...keep(collapsed), ...unlocked(before?.collapsed ?? [])]);
    set(chippedCollapsedAtom, keep(folded));
    set(homeOnlyGroupsAtom, [...keep(homeOnly), ...unlocked(before?.homeOnly ?? [])]);
    set(groupsBeforeCycleAtom, null);
  }
});

// The Pinned header's click. Same three steps as ⌘0, for pinned alone. hasChips
// skips step two for a pinned list with nothing to fold, or that click is a no-op
// the user has to press through.
export const togglePinnedSectionAtom = atom(null, (get, set, hasChips = false) => {
  const onWorkspaces = get(sidebarVisibleAtom) && get(sidebarModeAtom) === "workspaces";
  // A hand-toggle abandons the cycle — the next ⌘0 snapshots what's on screen then.
  set(groupsBeforeCycleAtom, null);
  set(collapseTickAtom, (n) => n + 1);
  if (!onWorkspaces) {
    set(sidebarModeAtom, "workspaces");
    set(sidebarVisibleAtom, true);
    setPinnedStep(set, 0);
    return;
  }
  if (!get(pinnedCollapsedAtom)) setPinnedStep(set, 1);
  else if (hasChips && !get(pinnedChippedCollapsedAtom)) setPinnedStep(set, 3);
  else setPinnedStep(set, 0);
});

// The group header's click, which ⌘⏎ + the group's digit reaches through the hint
// overlay. Same reveal rule as ⌘0 above. Works on a locked group: the lock only keeps
// ⌘0 out.
export const toggleGroupCollapsedAtom = atom(
  null,
  (get, set, name: string, hasChips = false, hasHome = false) => {
    const onWorkspaces = get(sidebarVisibleAtom) && get(sidebarModeAtom) === "workspaces";
    // A hand-toggle abandons the cycle — the next ⌘0 snapshots what's on screen then.
    set(groupsBeforeCycleAtom, null);
    set(collapseTickAtom, (n) => n + 1);
    // 0 open, 1 collapsed (chipped cards and a live session stay), 2 session card
    // only, 3 folded. A step is skipped when it would show what the one before did:
    // 2 without a home, 3 without chips (collapsed already hides everything).
    const step = !get(collapsedGroupsAtom).includes(name)
      ? 0
      : get(chippedCollapsedAtom).includes(name)
        ? 3
        : get(homeOnlyGroupsAtom).includes(name)
          ? 2
          : 1;
    const next = !onWorkspaces
      ? 0
      : step === 0
        ? 1
        : step === 1 && hasHome
          ? 2
          : step < 3 && hasChips
            ? 3
            : 0;
    if (!onWorkspaces) {
      set(sidebarModeAtom, "workspaces");
      set(sidebarVisibleAtom, true);
    }
    const without = (prev: string[]) => prev.filter((g) => g !== name);
    set(collapsedGroupsAtom, (prev) => (next === 0 ? without(prev) : [...without(prev), name]));
    set(homeOnlyGroupsAtom, (prev) => (next === 2 ? [...without(prev), name] : without(prev)));
    set(chippedCollapsedAtom, (prev) => (next === 3 ? [...without(prev), name] : without(prev)));
  },
);

// --- Persist collapse state ---

// Everything the ⌘0 cycle and the locks read, the in-flight snapshot included, so the
// cycle's last press after a reload still restores what it closed.
const collapseStateAtom = atom((get) => ({
  pinnedCollapsed: get(pinnedCollapsedAtom),
  pinnedChippedCollapsed: get(pinnedChippedCollapsedAtom),
  pinnedLocked: get(pinnedLockedAtom),
  collapsedGroups: get(collapsedGroupsAtom),
  chippedCollapsed: get(chippedCollapsedAtom),
  homeOnlyGroups: get(homeOnlyGroupsAtom),
  lockedGroups: get(lockedGroupsAtom),
  groupsBeforeCycle: get(groupsBeforeCycleAtom),
}));

const COLLAPSE_FILE = "workspace-collapse.json";
let collapseTimer: ReturnType<typeof setTimeout> | undefined;
let collapseLoaded = false;

export function flushCollapseState() {
  clearTimeout(collapseTimer);
  collapseTimer = undefined;
  // Before the load lands, the atoms still hold defaults that would overwrite the file.
  if (!collapseLoaded) return;
  void window.store.write(COLLAPSE_FILE, getDefaultStore().get(collapseStateAtom));
}

export async function initCollapseState(): Promise<() => void> {
  const store = getDefaultStore();
  const names = (v: unknown): string[] => (Array.isArray(v) ? v.filter((g) => typeof g === "string") : []);
  try {
    const saved = await window.store.read(COLLAPSE_FILE);
    if (saved) {
      store.set(pinnedCollapsedAtom, saved.pinnedCollapsed === true);
      store.set(pinnedChippedCollapsedAtom, saved.pinnedChippedCollapsed === true);
      store.set(pinnedLockedAtom, saved.pinnedLocked === true);
      store.set(collapsedGroupsAtom, names(saved.collapsedGroups));
      store.set(chippedCollapsedAtom, names(saved.chippedCollapsed));
      store.set(homeOnlyGroupsAtom, names(saved.homeOnlyGroups));
      store.set(lockedGroupsAtom, names(saved.lockedGroups));
      const before = saved.groupsBeforeCycle;
      store.set(
        groupsBeforeCycleAtom,
        before ? { collapsed: names(before.collapsed), homeOnly: names(before.homeOnly) } : null,
      );
    }
  } catch {
    // Nothing saved yet.
  }
  collapseLoaded = true;
  window.addEventListener("beforeunload", flushCollapseState);
  const unsub = store.sub(collapseStateAtom, () => {
    clearTimeout(collapseTimer);
    collapseTimer = setTimeout(flushCollapseState, 500);
  });
  return () => {
    unsub();
    window.removeEventListener("beforeunload", flushCollapseState);
  };
}

// --- Search state ---

export const searchQueryAtom = atom("");
export const searchCaseSensitiveAtom = atom(false);
export const searchRegexAtom = atom(false);
export const searchLoadingAtom = atom(false);
export const searchResultsAtom = atom<SearchFileResult[]>([]);
export const searchSessionIdAtom = atom("");
export const searchIncludeGlobAtom = atom("");
export const searchExcludeGlobAtom = atom("");
export const searchReplaceQueryAtom = atom("");
export const searchReplaceModeAtom = atom(false);

// --- Search execution ---

export const executeSearchAtom = atom(null, async (get, set, cwd: string) => {
  const query = get(searchQueryAtom);
  const caseSensitive = get(searchCaseSensitiveAtom);
  const regex = get(searchRegexAtom);
  const includeGlob = get(searchIncludeGlobAtom);
  const excludeGlob = get(searchExcludeGlobAtom);

  // Cancel previous search
  const prevSession = get(searchSessionIdAtom);
  if (prevSession) {
    window.search.cancel(prevSession);
  }

  if (!query.trim()) {
    set(searchResultsAtom, []);
    set(searchLoadingAtom, false);
    set(searchSessionIdAtom, "");
    return;
  }

  const sessionId = `search-${Date.now()}`;
  set(searchSessionIdAtom, sessionId);
  set(searchResultsAtom, []);
  set(searchLoadingAtom, true);

  window.search.execute({ query, cwd, caseSensitive, regex, sessionId, includeGlob, excludeGlob });
});

// --- Toggle collapse ---

export const toggleFileCollapseAtom = atom(null, (get, set, filePath: string) => {
  const results = get(searchResultsAtom);
  set(
    searchResultsAtom,
    results.map((r) =>
      r.filePath === filePath ? { ...r, collapsed: !r.collapsed } : r
    )
  );
});

// --- Ripgrep JSON parser ---

function parseRgLine(line: string): { filePath: string; match: SearchMatch } | null {
  try {
    const obj = JSON.parse(line);
    if (obj.type !== "match") return null;
    const data = obj.data;
    const filePath = data.path?.text;
    const lineNumber = data.line_number;
    const text = data.lines?.text?.replace(/\n$/, "") || "";
    const submatches = data.submatches || [];
    if (!filePath || !lineNumber) return null;

    const sub = submatches[0];
    const matchStart = sub?.start ?? 0;
    const matchEnd = sub?.end ?? 0;

    return {
      filePath,
      match: {
        line: lineNumber,
        column: matchStart + 1,
        text,
        matchStart,
        matchEnd,
      },
    };
  } catch {
    return null;
  }
}

// --- IPC listener hook ---

export function useSearchListener() {
  useEffect(() => {
    const store = getDefaultStore();

    const unsubResult = window.search.onResult((payload) => {
      const currentSession = store.get(searchSessionIdAtom);
      const sessionId = payload.sessionId;
      if (sessionId !== currentSession) return;

      let filePath: string;
      let match: SearchMatch;

      if (payload.line) {
        // Ripgrep JSON format
        const parsed = parseRgLine(payload.line);
        if (!parsed) return;
        filePath = parsed.filePath;
        match = parsed.match;
      } else if (payload.data) {
        // Node.js fallback format
        if (payload.data.type !== "match") return;
        filePath = payload.data.filePath;
        match = {
          line: payload.data.line,
          column: payload.data.column,
          text: payload.data.text,
          matchStart: payload.data.matchStart,
          matchEnd: payload.data.matchEnd,
        };
      } else {
        return;
      }

      const results = store.get(searchResultsAtom);
      const existing = results.find((r) => r.filePath === filePath);
      if (existing) {
        store.set(
          searchResultsAtom,
          results.map((r) =>
            r.filePath === filePath
              ? { ...r, matches: [...r.matches, match] }
              : r
          )
        );
      } else {
        store.set(searchResultsAtom, [
          ...results,
          { filePath, matches: [match], collapsed: false },
        ]);
      }
    });

    const unsubDone = window.search.onDone((payload) => {
      const currentSession = store.get(searchSessionIdAtom);
      if (payload.sessionId === currentSession) {
        store.set(searchLoadingAtom, false);
      }
    });

    return () => {
      unsubResult();
      unsubDone();
    };
  }, []);
}
