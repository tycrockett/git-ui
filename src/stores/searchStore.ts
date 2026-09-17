import { atom, getDefaultStore } from "jotai";
import { useEffect } from "react";
import { sidebarVisibleAtom } from "./editorStore";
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

// Whether a collapsed group also hides the cards drawing a chip list — step two
// of the ⌘0 cycle. Those rows are the only live state in the panel, so a plain
// collapse leaves them showing and this is what finally folds them away.
export const chippedCollapsedAtom = atom(false);

// What was collapsed before the cycle started, so the last press re-opens only
// the groups the cycle itself closed. null = no cycle in flight.
const groupsBeforeCycleAtom = atom<string[] | null>(null);

// Pinned's own step two of the ⌘0 cycle — same job as chippedCollapsedAtom above.
export const pinnedChippedCollapsedAtom = atom(false);

// ⌘0 cycles pinned and the groups: collapse keeping chipped cards, fold those, restore.
// Off screen it only reveals — groups untouched, so it can't reopen ones closed by hand.
export const togglePinnedCollapsedAtom = atom(null, (get, set) => {
  const onWorkspaces = get(sidebarVisibleAtom) && get(sidebarModeAtom) === "workspaces";
  if (!onWorkspaces) {
    set(sidebarModeAtom, "workspaces");
    set(sidebarVisibleAtom, true);
    set(pinnedCollapsedAtom, false);
    set(pinnedChippedCollapsedAtom, false);
    return;
  }
  if (!get(pinnedCollapsedAtom)) {
    set(pinnedCollapsedAtom, true);
    set(pinnedChippedCollapsedAtom, false);
  } else if (!get(pinnedChippedCollapsedAtom)) {
    set(pinnedChippedCollapsedAtom, true);
  } else {
    set(pinnedCollapsedAtom, false);
    set(pinnedChippedCollapsedAtom, false);
  }
  const groups = get(settingsAtom).groups || [];
  if (groups.length === 0) return;
  const before = get(groupsBeforeCycleAtom);
  if (before === null) {
    set(groupsBeforeCycleAtom, get(collapsedGroupsAtom));
    set(collapsedGroupsAtom, groups);
    set(chippedCollapsedAtom, false);
  } else if (!get(chippedCollapsedAtom)) {
    set(chippedCollapsedAtom, true);
  } else {
    set(collapsedGroupsAtom, before);
    set(chippedCollapsedAtom, false);
    set(groupsBeforeCycleAtom, null);
  }
});

// The group header's click, which ⌘⏎ + the group's digit reaches through the hint
// overlay. Same reveal rule as ⌘0 above.
export const toggleGroupCollapsedAtom = atom(null, (get, set, name: string) => {
  const onWorkspaces = get(sidebarVisibleAtom) && get(sidebarModeAtom) === "workspaces";
  // A hand-toggle abandons the cycle — the next ⌘0 snapshots what's on screen then.
  set(groupsBeforeCycleAtom, null);
  if (onWorkspaces) {
    set(collapsedGroupsAtom, (prev) =>
      prev.includes(name) ? prev.filter((g) => g !== name) : [...prev, name]
    );
  } else {
    set(sidebarModeAtom, "workspaces");
    set(sidebarVisibleAtom, true);
    set(collapsedGroupsAtom, (prev) => prev.filter((g) => g !== name));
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
