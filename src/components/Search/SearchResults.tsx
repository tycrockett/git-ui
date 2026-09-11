import { useAtom } from "jotai";
import {
  searchResultsAtom,
  toggleFileCollapseAtom,
} from "../../stores/searchStore";
import { openFileAtLineAtom } from "../../stores/editorStore";
import { settingsAtom } from "../../stores/directoryStore";
import { StackCaret } from "../StackCaret";

export function SearchResults() {
  const [results] = useAtom(searchResultsAtom);
  const [, toggleCollapse] = useAtom(toggleFileCollapseAtom);
  const [, openFileAtLine] = useAtom(openFileAtLineAtom);
  const [settings] = useAtom(settingsAtom);

  const cwd = settings.directory || "";

  if (results.length === 0) return null;

  const totalMatches = results.reduce((sum, r) => sum + r.matches.length, 0);

  return (
    <div className="text-xs">
      <div className="px-3 py-1" style={{ color: "var(--theme-fg-faint)" }}>
        {totalMatches} result{totalMatches !== 1 ? "s" : ""} in {results.length} file
        {results.length !== 1 ? "s" : ""}
      </div>
      {results.map((file) => {
        const relPath = cwd && file.filePath.startsWith(cwd)
          ? file.filePath.slice(cwd.length + 1)
          : file.filePath;

        return (
          <div key={file.filePath} className="animate-rise-in">
            <button
              className="w-full text-left px-3 py-1 flex items-center gap-1 hover:bg-white/5 cursor-pointer"
              onClick={() => toggleCollapse(file.filePath)}
            >
              <StackCaret
                open={!file.collapsed}
                size={10}
                style={{ color: "var(--theme-fg-faint)" }}
              />
              <span className="truncate flex-1" style={{ color: "var(--theme-fg)" }}>{relPath}</span>
              <span className="ml-1" style={{ color: "var(--theme-fg-faint)" }}>{file.matches.length}</span>
            </button>
            {!file.collapsed &&
              file.matches.map((match, i) => (
                <button
                  key={`${match.line}:${match.column}:${i}`}
                  className="w-full text-left pl-6 pr-3 py-0.5 flex gap-2 hover:bg-white/5 cursor-pointer"
                  onClick={() =>
                    openFileAtLine({
                      filePath: file.filePath,
                      line: match.line,
                      column: match.column,
                    })
                  }
                >
                  <span className="w-8 text-right flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }}>
                    {match.line}
                  </span>
                  <span className="truncate" style={{ color: "var(--theme-fg-muted)" }}>
                    {match.text.slice(0, match.matchStart)}
                    <span className="bg-yellow-500/30 text-yellow-200">
                      {match.text.slice(match.matchStart, match.matchEnd)}
                    </span>
                    {match.text.slice(match.matchEnd)}
                  </span>
                </button>
              ))}
          </div>
        );
      })}
    </div>
  );
}
