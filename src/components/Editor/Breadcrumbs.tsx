import { useAtom } from "jotai";
import { settingsAtom } from "../../stores/directoryStore";
import { definitionLoadingAtom, definitionClickedAtom } from "../../stores/editorStore";
import type { Tab } from "../../stores/editorStore";

interface BreadcrumbsProps {
  tab: Tab;
}

export function Breadcrumbs({ tab }: BreadcrumbsProps) {
  const [settings] = useAtom(settingsAtom);
  const [defLoading] = useAtom(definitionLoadingAtom);
  const [defClicked] = useAtom(definitionClickedAtom);
  const cwd = settings.directory || "";

  let displayPath = tab.filePath;
  if (cwd && displayPath.startsWith(cwd)) {
    displayPath = displayPath.slice(cwd.length + 1);
  }

  const segments = displayPath.split("/").filter(Boolean);

  return (
    <div
      className="flex items-center gap-0.5 px-3 py-1 text-xs overflow-hidden flex-shrink-0"
      style={{ borderBottom: "1px solid var(--theme-border-subtle)", color: "var(--theme-fg-faint)" }}
    >
      {segments.map((segment, i) => {
        const isLast = i === segments.length - 1;
        return (
          <span key={i} className="flex items-center gap-0.5 flex-shrink-0">
            {i > 0 && <span style={{ color: "var(--theme-fg-faint)" }}>/</span>}
            <span
              style={{ color: isLast ? "var(--theme-fg)" : "var(--theme-fg-faint)" }}
              className={isLast ? "font-medium" : ""}
            >
              {segment}
            </span>
          </span>
        );
      })}
      {defLoading && defClicked && (
        <span className="ml-auto flex items-center gap-1 flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }}>
          <span
            className="w-2.5 h-2.5 rounded-full"
            style={{ border: "1.5px solid var(--theme-fg-faint)", borderTopColor: "transparent", animation: "spin 1.2s linear infinite" }}
          />
          <span>Searching…</span>
        </span>
      )}
    </div>
  );
}
