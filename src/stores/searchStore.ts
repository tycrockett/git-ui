import { atom, getDefaultStore } from "jotai";
import { useEffect } from "react";
import { chippedWorkspacesAtom, sidebarVisibleAtom } from "./editorStore";
import { settingsAtom } from "./directoryStore";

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

// Names of the collapsed tab groups. Not persisted, same as pinned above.
export const collapsedGroupsAtom = atom<string[]>([]);

// The collapsed groups that also hide the cards drawing a chip list — step two of
// the ⌘0 cycle, and the header click's own middle step. Those rows are the only
// live state in the panel, so a plain collapse leaves them showing and this is what
// finally folds them away. Per group: a click folds one, ⌘0 folds them all.
export const chippedCollapsedAtom = atom<string[]>([]);

// Bumped by every writer below, so the panel can arm its grid-rows transition in
// the SAME render that collapses. Armed a render later — an effect watching the
// collapse state — the height has already snapped and nothing is left to animate.
export const collapseTickAtom = atom(0);

// What was collapsed before the cycle started, so the last press re-opens only
// the groups the cycle itself closed. null = no cycle in flight.
const groupsBeforeCycleAtom = atom<string[] | null>(null);

// Pinned's own step two of the ⌘0 cycle — same job as chippedCollapsedAtom above.
export const pinnedChippedCollapsedAtom = atom(false);

// The one step both halves of the cycle ride on: 0 open, 1 collapsed, 2 folded.
// Least-collapsed wins, so a hand toggle that pulled them apart can't cost a press
// that moves nothing — one ⌘0 always lands both on the same step.
export const cycleStepAtom = atom((get) => {
  const pin = get(pinnedCollapsedAtom) ? (get(pinnedChippedCollapsedAtom) ? 2 : 1) : 0;
  const groups = get(settingsAtom).groups || [];
  if (groups.length === 0) return pin;
  const collapsed = get(collapsedGroupsAtom);
  const folded = get(chippedCollapsedAtom);
  const grp = !groups.every((g) => collapsed.includes(g))
    ? 0
    : !groups.every((g) => folded.includes(g))
      ? 1
      : 2;
  return Math.min(pin, grp);
});

// Step two only exists for rows drawing a chip list. Nothing chipped on screen and
// it is a two-step cycle, or ⌘0 spends a press on a fold that shows nothing.
const cycleStepsAtom = atom((get) => {
  const chips = get(chippedWorkspacesAtom);
  const s = get(settingsAtom);
  const rows = [...(s.pinned || []), ...(s.tabs || [])];
  const chipped = rows.some((t: any) =>
    typeof t === "string" ? chips.has(t) : !t.hidden && chips.has(t.path)
  );
  return chipped ? 3 : 2;
});

type Setter = (a: any, v?: any) => void;
const setPinnedStep = (set: Setter, step: number) => {
  set(pinnedCollapsedAtom, step > 0);
  set(pinnedChippedCollapsedAtom, step === 2);
};

// ⌘0 cycles pinned and the groups together: collapse keeping chipped cards, fold
// those, restore. Off screen it only reveals — groups untouched, so it can't reopen
// ones closed by hand.
export const togglePinnedCollapsedAtom = atom(null, (get, set) => {
  const onWorkspaces = get(sidebarVisibleAtom) && get(sidebarModeAtom) === "workspaces";
  set(collapseTickAtom, (n) => n + 1);
  if (!onWorkspaces) {
    set(sidebarModeAtom, "workspaces");
    set(sidebarVisibleAtom, true);
    setPinnedStep(set, 0);
    return;
  }
  const steps = get(cycleStepsAtom);
  // Clamp: the last chip can close while the panel sits at step 2, and (2+1)%2
  // would strand it on collapsed forever.
  const next = (Math.min(get(cycleStepAtom), steps - 1) + 1) % steps;
  setPinnedStep(set, next);
  const groups = get(settingsAtom).groups || [];
  if (groups.length === 0) return;
  const collapsed = get(collapsedGroupsAtom);
  if (next === 1) {
    // Already all-collapsed means there is nothing to restore to, and step 0 has to
    // expand everything rather than snap back to the same closed panel.
    if (!groups.every((g) => collapsed.includes(g))) set(groupsBeforeCycleAtom, collapsed);
    set(collapsedGroupsAtom, groups);
    set(chippedCollapsedAtom, []);
  } else if (next === 2) {
    set(collapsedGroupsAtom, groups);
    set(chippedCollapsedAtom, groups);
  } else {
    // null when header clicks reached this state without the cycle ever starting —
    // expanding everything is what the cycle's last press means anyway.
    set(collapsedGroupsAtom, get(groupsBeforeCycleAtom) ?? []);
    set(chippedCollapsedAtom, []);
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
  else if (hasChips && !get(pinnedChippedCollapsedAtom)) setPinnedStep(set, 2);
  else setPinnedStep(set, 0);
});

// The group header's click, which ⌘⏎ + the group's digit reaches through the hint
// overlay. Same reveal rule as ⌘0 above.
export const toggleGroupCollapsedAtom = atom(null, (get, set, name: string, hasChips = false) => {
  const onWorkspaces = get(sidebarVisibleAtom) && get(sidebarModeAtom) === "workspaces";
  // A hand-toggle abandons the cycle — the next ⌘0 snapshots what's on screen then.
  set(groupsBeforeCycleAtom, null);
  set(collapseTickAtom, (n) => n + 1);
  if (onWorkspaces) {
    // Same three steps as ⌘0, for one group. hasChips skips step two for a group
    // with nothing to fold, or that click is a no-op the user has to press through.
    if (!get(collapsedGroupsAtom).includes(name)) {
      set(collapsedGroupsAtom, (prev) => [...prev, name]);
      set(chippedCollapsedAtom, (prev) => prev.filter((g) => g !== name));
    } else if (hasChips && !get(chippedCollapsedAtom).includes(name)) {
      set(chippedCollapsedAtom, (prev) => [...prev, name]);
    } else {
      set(collapsedGroupsAtom, (prev) => prev.filter((g) => g !== name));
      set(chippedCollapsedAtom, (prev) => prev.filter((g) => g !== name));
    }
  } else {
    set(sidebarModeAtom, "workspaces");
    set(sidebarVisibleAtom, true);
    set(collapsedGroupsAtom, (prev) => prev.filter((g) => g !== name));
    set(chippedCollapsedAtom, (prev) => prev.filter((g) => g !== name));
  }
});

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
