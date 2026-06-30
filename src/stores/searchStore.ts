import { atom, getDefaultStore } from "jotai";
import { useEffect } from "react";
import { sidebarVisibleAtom } from "./editorStore";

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

export const sidebarModeAtom = atom<"files" | "search" | "workspaces">("files");

export const toggleSearchPanelAtom = atom(null, (get, set) => {
  const mode = get(sidebarModeAtom);
  if (mode === "search") {
    set(sidebarModeAtom, "files");
  } else {
    set(sidebarModeAtom, "search");
    // Ensure sidebar is visible
    if (!get(sidebarVisibleAtom)) {
      set(sidebarVisibleAtom, true);
    }
  }
});

// The pin toggle swaps the sidebar to the workspaces list (pinned + un-pinned
// directories) in place of the file tree. Toggling again returns to files. If
// the sidebar is hidden, it's revealed in workspaces mode.
export const toggleWorkspacesPanelAtom = atom(null, (get, set) => {
  const showing = get(sidebarVisibleAtom) && get(sidebarModeAtom) === "workspaces";
  if (showing) {
    set(sidebarModeAtom, "files");
  } else {
    set(sidebarModeAtom, "workspaces");
    if (!get(sidebarVisibleAtom)) {
      set(sidebarVisibleAtom, true);
    }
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
