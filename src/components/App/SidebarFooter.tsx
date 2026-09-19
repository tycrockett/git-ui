import React, { useEffect, useRef, useState } from "react";
import {
  CaretDownIcon,
  GithubLogoIcon,
  TreeStructureIcon,
  GearIcon,
  SpinnerIcon,
  TerminalIcon,
  GraphIcon,
  RobotIcon,
} from "@phosphor-icons/react";
import { useSetAtom } from "jotai";
import { openSettingsAtom } from "../../stores/editorStore";
import { openAgentsViewAtom } from "../../stores/agentsStore";
import type { LocStats } from "../../hooks/useGitStatus";

interface BranchInfo {
  hasRemote: boolean;
  name: string;
  isWorktree: boolean;
}

interface SidebarFooterProps {
  currentBranch?: string;
  branches: BranchInfo[];
  branchesLoading?: boolean;
  prUrl?: string | null;
  prLoading?: boolean;
  locStats?: LocStats;
  onBranchSelect: (branch: string) => void;
  onRunCommand?: (cmd: string) => void;
  resultsOpen: boolean;
  onResultsOpen: () => void;
  onResultsClose: () => void;
  // The command-palette modal (ResultsDropdown) is mounted at the app level so
  // ⌘T works even when the sidebar — and this footer — is hidden. The trigger
  // button lives here and shares its ref so outside-click dismissal behaves.
  commandTriggerRef: React.RefObject<HTMLButtonElement | null>;
}

const BRANCH_MENU_WIDTH = 256;

// ponytail: temporarily hidden — the directory · branch label in SidebarTabs
// replaces it. Flip to true to bring the picker back.
const SHOW_BRANCH_PICKER = false;

type MenuPos = { left: number; bottom: number };

// Place a fixed-positioned popover just above `trigger`, right-aligned to it and
// clamped to the viewport. Fixed positioning is used (rather than absolute)
// because the left pane clips its overflow, which would otherwise hide the menu.
const posAbove = (trigger: HTMLElement | null, width: number): MenuPos | null => {
  if (!trigger) return null;
  const r = trigger.getBoundingClientRect();
  return {
    left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)),
    bottom: window.innerHeight - r.top + 6,
  };
};

export const SidebarFooter: React.FC<SidebarFooterProps> = ({
  currentBranch,
  branches,
  branchesLoading,
  prUrl,
  prLoading,
  locStats,
  onBranchSelect,
  onRunCommand,
  resultsOpen,
  onResultsOpen,
  onResultsClose,
  commandTriggerRef,
}) => {
  const [branchDropdownOpen, setBranchDropdownOpen] = useState(false);
  const [branchFilter, setBranchFilter] = useState("");
  const [branchPos, setBranchPos] = useState<MenuPos | null>(null);
  const branchBtnRef = useRef<HTMLButtonElement>(null);
  const branchMenuRef = useRef<HTMLDivElement>(null);
  const branchFilterRef = useRef<HTMLInputElement>(null);

  const openSettings = useSetAtom(openSettingsAtom);
  const openAgents = useSetAtom(openAgentsViewAtom);

  // Close branch dropdown on outside click (the menu renders detached via fixed
  // positioning, so both it and the trigger must be treated as "inside").
  useEffect(() => {
    if (!branchDropdownOpen) return;
    const handler = (e: MouseEvent) => {
      const t = e.target as Node;
      if (branchMenuRef.current?.contains(t) || branchBtnRef.current?.contains(t)) return;
      setBranchDropdownOpen(false);
      setBranchFilter("");
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [branchDropdownOpen]);

  useEffect(() => {
    if (branchDropdownOpen) branchFilterRef.current?.focus();
  }, [branchDropdownOpen]);

  const toggleBranchDropdown = () => {
    if (branchDropdownOpen) {
      setBranchDropdownOpen(false);
      setBranchFilter("");
    } else {
      setBranchPos(posAbove(branchBtnRef.current, BRANCH_MENU_WIDTH));
      setBranchDropdownOpen(true);
      setBranchFilter("");
    }
  };

  const currentBranchInfo = branches.find((b) => b.name === currentBranch);
  const filteredBranches = branches.filter(
    (b) => b.name !== currentBranch && b.name.toLowerCase().includes(branchFilter.toLowerCase())
  );

  return (
    <div
      data-hint-group="sidebar-footer"
      className="flex flex-col gap-1.5 px-2 py-2"
      style={{ borderTop: "1px solid var(--theme-border)" }}
    >
      {SHOW_BRANCH_PICKER && (branchesLoading || currentBranch) && (
        <div className="flex items-center gap-1.5">
          {branchesLoading && !currentBranch ? (
            <div
              className="flex items-center gap-1 flex-1 px-2 py-0.5"
              style={{ color: "var(--theme-fg-muted)" }}
            >
              <SpinnerIcon size={12} className="animate-spin" />
            </div>
          ) : (
            <button
              ref={branchBtnRef}
              onClick={toggleBranchDropdown}
              className="flex items-center gap-1 min-w-0 flex-1 my-1 px-3 py-2.5 rounded-md transition-colors cursor-pointer"
              style={{ color: "var(--theme-accent)", border: "1px solid var(--theme-border)" }}
            >
              {currentBranchInfo?.isWorktree && (
                <TreeStructureIcon size={10} className="flex-shrink-0 text-amber-400" />
              )}
              <span className="truncate">{currentBranch}</span>
              <CaretDownIcon
                size={10}
                className={`flex-shrink-0 ml-auto transition-transform ${branchDropdownOpen ? "rotate-180" : ""}`}
              />
            </button>
          )}
        </div>
      )}

      <div className="flex items-center gap-1.5">
        <button
          onClick={() => openSettings()}
          className="flex-shrink-0 flex items-center justify-center p-1 transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
          style={{
            color: "var(--theme-fg-muted)",
            background: "var(--theme-bg-surface)",
            border: "1px solid var(--theme-border)",
            borderRadius: 6,
          }}
          title="Settings"
        >
          <GearIcon size={14} weight="bold" />
        </button>
        <button
          ref={commandTriggerRef}
          onClick={() => (resultsOpen ? onResultsClose() : onResultsOpen())}
          className="flex-shrink-0 flex items-center justify-center p-1 transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
          style={{
            color: "var(--theme-fg-muted)",
            background: "var(--theme-bg-surface)",
            border: "1px solid var(--theme-border)",
            borderRadius: 6,
          }}
          title="Open command palette (⌘T)"
        >
          <TerminalIcon size={14} weight="bold" />
        </button>
        <button
          onClick={() => onRunCommand?.("bolt")}
          className="flex-shrink-0 flex items-center justify-center p-1 transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
          style={{
            color: "var(--theme-fg-muted)",
            background: "var(--theme-bg-surface)",
            border: "1px solid var(--theme-border)",
            borderRadius: 6,
          }}
          title="Open Bolt"
        >
          <GraphIcon size={14} weight="bold" />
        </button>
        <button
          onClick={() => openAgents()}
          className="flex-shrink-0 flex items-center justify-center p-1 transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
          style={{
            color: "var(--theme-fg-muted)",
            background: "var(--theme-bg-surface)",
            border: "1px solid var(--theme-border)",
            borderRadius: 6,
          }}
          title="Agents"
        >
          <RobotIcon size={14} weight="bold" />
        </button>

        {currentBranch &&
          (prUrl ||
            prLoading ||
            (locStats && (locStats.all.add > 0 || locStats.all.del > 0))) && (
          <div className="flex items-center gap-1.5 ml-auto">
            {/* A refresh with a PR already known keeps the icon — the spinner is
                only for the window where there's nothing to show yet. */}
            {!prUrl && prLoading && (
              <div
                className="flex-shrink-0 flex items-center justify-center p-1"
                style={{
                  color: "var(--theme-fg-muted)",
                  background: "var(--theme-bg-surface)",
                  border: "1px solid var(--theme-border)",
                  borderRadius: 6,
                }}
                title="Checking for a pull request…"
              >
                <SpinnerIcon size={14} weight="bold" className="animate-spin" />
              </div>
            )}
            {prUrl && (
              <button
                onClick={() => onRunCommand?.("open")}
                className="flex-shrink-0 flex items-center justify-center p-1 transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                style={{
                  color: "var(--theme-accent)",
                  background: "var(--theme-bg-surface)",
                  border: "1px solid var(--theme-border)",
                  borderRadius: 6,
                }}
                title="Open pull request (⌘⇧O)"
              >
                <GithubLogoIcon size={14} weight="bold" />
              </button>
            )}
            {locStats && (locStats.all.add > 0 || locStats.all.del > 0) && (() => {
              const hasCommitted = locStats.committed.add > 0 || locStats.committed.del > 0;
              const hasUncommitted = locStats.uncommitted.add > 0 || locStats.uncommitted.del > 0;
              const main = hasCommitted ? locStats.committed : locStats.uncommitted;
              const showParen = hasCommitted && hasUncommitted;
              return (
                <div
                  className="flex items-center gap-1 text-xs font-mono tabular-nums"
                  title={
                    showParen
                      ? `Since default: +${locStats.committed.add} / -${locStats.committed.del} · Uncommitted: +${locStats.uncommitted.add} / -${locStats.uncommitted.del}`
                      : hasCommitted
                        ? `+${locStats.committed.add} / -${locStats.committed.del} since default branch`
                        : `Uncommitted: +${locStats.uncommitted.add} / -${locStats.uncommitted.del}`
                  }
                >
                  <span style={{ color: "var(--theme-success, #98c379)" }}>
                    +{main.add}
                    {showParen && (
                      <span style={{ color: "var(--theme-fg-faint)" }}> (+{locStats.uncommitted.add})</span>
                    )}
                  </span>
                  <span style={{ color: "var(--theme-fg-faint)" }}>/</span>
                  <span style={{ color: "var(--theme-error, #e06c75)" }}>
                    -{main.del}
                    {showParen && (
                      <span style={{ color: "var(--theme-fg-faint)" }}> (-{locStats.uncommitted.del})</span>
                    )}
                  </span>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Branch dropdown — fixed, opens upward from the branch button */}
      {branchDropdownOpen && branchPos && (
        <div
          ref={branchMenuRef}
          className="fixed rounded-md shadow-xl z-50 overflow-hidden p-1.5"
          style={{
            left: branchPos.left,
            bottom: branchPos.bottom,
            width: BRANCH_MENU_WIDTH,
            background: "var(--theme-bg-widget)",
            border: "1px solid var(--theme-border)",
            animation: "branchSlideIn 0.15s ease-out",
          }}
        >
          <div className="p-2" style={{ borderBottom: "1px solid var(--theme-border)" }}>
            <input
              ref={branchFilterRef}
              type="text"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setBranchDropdownOpen(false);
                  setBranchFilter("");
                } else if (e.key === "Enter" && filteredBranches.length > 0) {
                  onBranchSelect(filteredBranches[0].name);
                  setBranchDropdownOpen(false);
                  setBranchFilter("");
                }
              }}
              placeholder="Filter branches..."
              className="w-full text-xs px-2.5 py-1.5 rounded outline-none"
              style={{ background: "var(--theme-bg-input)", color: "var(--theme-fg)" }}
            />
          </div>
          <div className="max-h-64 overflow-y-auto overflow-x-hidden py-1.5">
            {branchesLoading ? (
              <div className="flex items-center gap-2 px-3 py-2 text-xs" style={{ color: "var(--theme-fg-faint)" }}>
                <SpinnerIcon size={12} className="animate-spin" />
                <span>Loading branches...</span>
              </div>
            ) : filteredBranches.length === 0 ? (
              <div className="px-3 py-2 text-xs" style={{ color: "var(--theme-fg-faint)" }}>No branches found</div>
            ) : (
              filteredBranches.map((branch, i) => (
                <button
                  key={branch.name}
                  onClick={() => {
                    onBranchSelect(branch.name);
                    setBranchDropdownOpen(false);
                    setBranchFilter("");
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2.5 text-xs text-left transition-colors cursor-pointer"
                  style={{ color: "var(--theme-fg)", animation: `branchSlideIn 0.18s ease-out both`, animationDelay: `${Math.min(i, 15) * 20}ms` }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--theme-bg-hover)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                >
                  <span className="truncate grow">{branch.name}</span>
                  {branch.isWorktree && <TreeStructureIcon size={9} className="text-amber-400" />}
                </button>
              ))
            )}
          </div>
        </div>
      )}

    </div>
  );
};
