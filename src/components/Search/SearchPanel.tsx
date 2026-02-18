import { useCallback, useEffect, useRef } from "react";
import { useAtom } from "jotai";
import { settingsAtom } from "../../stores/directoryStore";
import {
  searchQueryAtom,
  searchCaseSensitiveAtom,
  searchRegexAtom,
  searchLoadingAtom,
  searchResultsAtom,
  executeSearchAtom,
  sidebarModeAtom,
  useSearchListener,
} from "../../stores/searchStore";
import { SearchResults } from "./SearchResults";

export function SearchPanel() {
  const [settings] = useAtom(settingsAtom);
  const [query, setQuery] = useAtom(searchQueryAtom);
  const [caseSensitive, setCaseSensitive] = useAtom(searchCaseSensitiveAtom);
  const [regex, setRegex] = useAtom(searchRegexAtom);
  const [loading] = useAtom(searchLoadingAtom);
  const [, executeSearch] = useAtom(executeSearchAtom);
  const [, setResults] = useAtom(searchResultsAtom);
  const [, setSidebarMode] = useAtom(sidebarModeAtom);
  const inputRef = useRef<HTMLInputElement>(null);

  useSearchListener();

  const cwd = settings.directory || "";

  const runSearch = useCallback(() => {
    if (cwd) executeSearch(cwd);
  }, [cwd, executeSearch]);

  // Focus input on mount
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      runSearch();
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="px-2 py-1.5 flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-wider font-medium" style={{ color: "var(--theme-fg-faint)" }}>
          Search
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => { setQuery(""); setResults([]); }}
            className="cursor-pointer p-0.5 transition-colors hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg-faint)", borderRadius: 4 }}
            title="Clear search"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
          <button
            onClick={() => setSidebarMode("files")}
            className="cursor-pointer p-0.5 transition-colors hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg-faint)", borderRadius: 4 }}
            title="Show file tree"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
            </svg>
          </button>
        </div>
      </div>
      <div className="px-2 pb-1.5 flex flex-col gap-1">
        <div className="flex items-center gap-1">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search files..."
            className="flex-1 rounded px-2 py-1 text-xs outline-none"
            style={{ background: "var(--theme-bg-input)", color: "var(--theme-fg)", border: "1px solid var(--theme-border)" }}
          />
          <button
            onClick={() => setCaseSensitive(!caseSensitive)}
            className="px-1.5 py-0.5 text-[10px] rounded cursor-pointer flex-shrink-0"
            style={caseSensitive ? {
              background: "color-mix(in srgb, var(--theme-accent) 20%, transparent)",
              border: "1px solid var(--theme-accent)",
              color: "var(--theme-accent)",
            } : {
              border: "1px solid var(--theme-border)",
              color: "var(--theme-fg-faint)",
            }}
            title="Case Sensitive"
          >
            Aa
          </button>
          <button
            onClick={() => setRegex(!regex)}
            className="px-1.5 py-0.5 text-[10px] rounded cursor-pointer flex-shrink-0"
            style={regex ? {
              background: "color-mix(in srgb, var(--theme-accent) 20%, transparent)",
              border: "1px solid var(--theme-accent)",
              color: "var(--theme-accent)",
            } : {
              border: "1px solid var(--theme-border)",
              color: "var(--theme-fg-faint)",
            }}
            title="Regex"
          >
            .*
          </button>
          {loading && (
            <span className="text-[10px] flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }}>Searching...</span>
          )}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        <SearchResults />
        <div className="h-24" />
      </div>
    </div>
  );
}
