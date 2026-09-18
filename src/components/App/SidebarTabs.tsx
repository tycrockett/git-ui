import React, { useEffect, useRef, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { FolderIcon, StackIcon, MagnifyingGlassIcon, TreeStructureIcon } from "@phosphor-icons/react";
import { sidebarModeAtom, cycleStepAtom, collapseTickAtom } from "../../stores/searchStore";
import { sidebarVisibleAtom } from "../../stores/editorStore";
import { settingsAtom } from "../../stores/directoryStore";
import { getRepoName } from "../../services/git/gitRepositoryOperations";

type Mode = "files" | "workspaces" | "search";

interface SidebarTabsProps {
  // Branch data lives in useGitStatus's local state, not an atom, so it has to
  // arrive as a prop from App.
  currentBranch?: string;
  isWorktree?: boolean;
}

const TABS: { mode: Mode; Icon: React.ComponentType<any>; label: string }[] = [
  { mode: "workspaces", Icon: StackIcon, label: "Workspaces" },
  { mode: "files", Icon: FolderIcon, label: "Directory" },
  { mode: "search", Icon: MagnifyingGlassIcon, label: "Search (⌘⇧F)" },
];

const CYCLE_STEPS = [0, 1, 2];
// Explicit px, not Tailwind spacing: :root sets font-size 75%, so w-1/gap-1 are 3px
// not 4 and every rem-derived guess at the pitch lands the slider off its dot.
const DOT = 10;
const GAP = 6;

const CycleDots: React.FC<{ step: number; from: number; fading: boolean }> = ({
  step,
  from,
  fading,
}) => {
  // Mount on the step we came from, then move — remounting straight onto the new
  // step gives the transition nothing to run from and the first press looks dead.
  const [pos, setPos] = useState(from);
  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setPos(step));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [step]);

  return (
    <span
      className={`flex-shrink-0 rounded-full px-1 py-0.5 transition-opacity duration-300 ${fading ? "opacity-0" : "opacity-100"}`}
      style={{ background: "var(--theme-bg-surface)" }}
    >
      <svg width="0" height="0" className="absolute">
        <filter id="cycle-goo" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="3" result="blur" />
          <feColorMatrix in="blur" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" />
        </filter>
      </svg>
      <span
        className="relative flex items-center"
        style={{ gap: GAP, height: DOT, filter: "url(#cycle-goo)" }}
      >
        {CYCLE_STEPS.map((i) => (
          <span
            key={i}
            className="rounded-full"
            style={{ width: DOT, height: DOT, background: "var(--theme-fg-faint)" }}
          />
        ))}
        <span
          className="absolute top-0 left-0 rounded-full"
          style={{
            width: DOT,
            height: DOT,
            background: "var(--theme-accent)",
            transform: `translateX(${pos * (DOT + GAP)}px)`,
            transition: "transform 300ms var(--ease-spring-soft)",
          }}
        />
      </span>
    </span>
  );
};

// The frameless window has no native title bar, so this bar doubles as the
// window drag handle ([-webkit-app-region:drag]); the buttons opt out.
export const SidebarTabs: React.FC<SidebarTabsProps> = ({ currentBranch, isWorktree }) => {
  const [mode, setMode] = useAtom(sidebarModeAtom);
  const setVisible = useSetAtom(sidebarVisibleAtom);
  const settings = useAtomValue(settingsAtom);

  const directory = settings.directory || "";

  const cycleStep = useAtomValue(cycleStepAtom);
  const collapseTick = useAtomValue(collapseTickAtom);
  const [cycleShown, setCycleShown] = useState(false);
  const [cycleFading, setCycleFading] = useState(false);
  const [cycleFrom, setCycleFrom] = useState(0);
  const lastStep = useRef(cycleStep);
  // Unmount trails the fade — it can't fade while gone, and staying mounted would
  // cost the branch label the pill's width for the whole session.
  useEffect(() => {
    if (!collapseTick) return;
    setCycleFrom(lastStep.current);
    lastStep.current = cycleStep;
    setCycleShown(true);
    setCycleFading(false);
    const out = setTimeout(() => setCycleFading(true), 1000);
    const gone = setTimeout(() => setCycleShown(false), 1300);
    return () => {
      clearTimeout(out);
      clearTimeout(gone);
    };
  }, [collapseTick]);

  // Same fetch-and-cancel shape as FileTree's header. `getRepoName` resolves a
  // worktree to its shared main repo, so this stays put while cd'ing around.
  const [repoName, setRepoName] = useState<string | null>(null);
  useEffect(() => {
    setRepoName(null);
    if (!directory) return;
    let cancelled = false;
    getRepoName(directory).then((name) => {
      if (!cancelled) setRepoName(name);
    });
    return () => {
      cancelled = true;
    };
  }, [directory]);

  return (
    <div
      data-hint-group="sidebar-chrome"
      className="[-webkit-app-region:drag] flex items-center gap-1 px-2 py-1.5"
    >
      {TABS.map(({ mode: m, Icon, label }) => {
        const active = mode === m;
        return (
          <button
            key={m}
            onClick={() => {
              setMode(m);
              setVisible(true);
            }}
            title={label}
            className="[-webkit-app-region:no-drag] flex-shrink-0 flex items-center justify-center w-7 h-7 rounded-md cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
            style={{
              color: active ? "var(--theme-accent)" : "var(--theme-fg-muted)",
              background: active ? "var(--theme-bg-surface)" : "transparent",
            }}
          >
            <Icon size={16} weight={active ? "fill" : "regular"} />
          </button>
        );
      })}

      {cycleShown && <CycleDots step={cycleStep} from={cycleFrom} fading={cycleFading} />}

      {(currentBranch || repoName) && (
        <div
          className="flex items-center gap-1.5 min-w-0 overflow-hidden ml-auto text-xs"
          title={directory}
        >
          {currentBranch && (
            <>
              {isWorktree && (
                <TreeStructureIcon size={10} className="flex-shrink-0 text-amber-400" />
              )}
              <span className="truncate" style={{ color: "var(--theme-accent)" }}>
                {currentBranch}
              </span>
            </>
          )}
          {currentBranch && repoName && (
            <span className="flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }}>
              ·
            </span>
          )}
          {repoName && (
            <span className="truncate" style={{ color: "var(--theme-fg-muted)" }}>
              {repoName}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
