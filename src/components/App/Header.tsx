import React, { useEffect, useRef, useState } from "react";
import { TabBar } from "./TabBar";
import { OrphanedWorkspaces, type OrphanedWorkspace } from "./OrphanedWorkspaces";
import { PinnedDirectories } from "./PinnedDirectories";
import { ResultsDropdown } from "./ResultsDropdown";
import type { Tab } from "../../types/app";
import {
  CaretDownIcon,
  CloudArrowUpIcon,
  CloudCheckIcon,
  CloudSlashIcon,
  TreeStructureIcon,
  DotsThreeVerticalIcon,
  GearIcon,
  SpinnerIcon,
  TerminalIcon,
} from "@phosphor-icons/react";
import { useSetAtom } from "jotai";
import { openSettingsAtom, openChangesAtom } from "../../stores/editorStore";
import { changesCommitAtom, loadChangedFilesAtom } from "../../stores/changesStore";
import type { LocStats } from "../../hooks/useGitStatus";

interface BranchInfo {
  hasRemote: boolean;
  name: string;
  isWorktree: boolean;
}

interface HeaderProps {
  directory: string;
  tabs: Tab[];
  currentBranch?: string;
  defaultBranch?: string;
  branches: BranchInfo[];
  branchesLoading?: boolean;
  hasChanges?: boolean;
  locStats?: LocStats;
  onBranchSelect: (branch: string) => void;
  statusMessage?: string;
  onTabClick: (tab: Tab) => void;
  onTabRemove: (e: React.MouseEvent<HTMLButtonElement>, tab: Tab) => void;
  onTabReorder: (tabs: Tab[]) => void;
  onTabColorChange: (tab: Tab, color: string | null) => void;
  onTabPinToggle: (tab: Tab) => void;
  pinned: Tab[];
  pinnedPaths: Set<string>;
  onOpenPinned: (tab: Tab) => void;
  onUnpinPinned: (tab: Tab) => void;
  orphanedWorkspaces: OrphanedWorkspace[];
  onOpenOrphan: (path: string, name: string) => void;
  onCloseOrphan: (path: string, name: string) => void;
  cmd: string;
  loading: boolean;
  onCmdChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onCmdSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onRunCommand?: (cmd: string) => void;
  inputRef: React.RefObject<HTMLInputElement>;
  resultsOpen: boolean;
  onResultsOpen: () => void;
  onResultsClose: () => void;
  results: any[];
  query: string;
  settings: any;
  status: any;
  metadata: any;
}

export const Header: React.FC<HeaderProps> = ({
  directory,
  tabs,
  currentBranch,
  defaultBranch,
  branches,
  branchesLoading,
  hasChanges,
  locStats,
  onBranchSelect,
  statusMessage: _statusMessage,
  onTabClick,
  onTabRemove,
  onTabReorder,
  onTabColorChange,
  onTabPinToggle,
  pinned,
  pinnedPaths,
  onOpenPinned,
  onUnpinPinned,
  orphanedWorkspaces,
  onOpenOrphan,
  onCloseOrphan,
  cmd,
  loading,
  onCmdChange,
  onCmdSubmit,
  onRunCommand,
  inputRef,
  resultsOpen,
  onResultsOpen,
  onResultsClose,
  results,
  query,
  settings,
  status,
  metadata,
}) => {
  const [branchDropdownOpen, setBranchDropdownOpen] = useState(false);
  const [branchFilter, setBranchFilter] = useState("");
  const branchDropdownRef = useRef<HTMLDivElement>(null);
  const branchFilterRef = useRef<HTMLInputElement>(null);

  // --- Three-dots menu state ---
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const openSettings = useSetAtom(openSettingsAtom);
  const openChanges = useSetAtom(openChangesAtom);
  const setChangesCommit = useSetAtom(changesCommitAtom);
  const loadChangedFiles = useSetAtom(loadChangedFilesAtom);
  const commandTriggerRef = useRef<HTMLButtonElement>(null);

  // Close branch dropdown on outside click
  useEffect(() => {
    if (!branchDropdownOpen) return;
    const handler = (e: MouseEvent) => {
      if (branchDropdownRef.current && !branchDropdownRef.current.contains(e.target as Node)) {
        setBranchDropdownOpen(false);
        setBranchFilter("");
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [branchDropdownOpen]);

  // Focus branch filter input when dropdown opens
  useEffect(() => {
    if (branchDropdownOpen) {
      branchFilterRef.current?.focus();
    }
  }, [branchDropdownOpen]);

  // Close menu on outside click
  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [menuOpen]);

  const currentBranchInfo = branches.find((b) => b.name === currentBranch);
  const filteredBranches = branches.filter(
    (b) => b.name !== currentBranch && b.name.toLowerCase().includes(branchFilter.toLowerCase())
  );

  return (
    <div className="[-webkit-app-region:drag] sticky top-0 z-10 p-2 rounded-md grid gap-2 relative">
      <div className="flex items-center gap-2">
        <div className="flex-shrink-0">
          <PinnedDirectories
            pinned={pinned}
            currentDirectory={directory}
            onOpen={onOpenPinned}
            onUnpin={onUnpinPinned}
          />
        </div>
        <div className="flex-shrink-0">
          <TabBar
            tabs={tabs}
            currentDirectory={directory}
            portsByPath={metadata?.ports}
            pinnedPaths={pinnedPaths}
            onTabClick={onTabClick}
            onTabRemove={onTabRemove}
            onTabReorder={onTabReorder}
            onTabColorChange={onTabColorChange}
            onTabPinToggle={onTabPinToggle}
          />
        </div>
        <div className="flex-shrink-0">
          <OrphanedWorkspaces orphans={orphanedWorkspaces} onOpen={onOpenOrphan} onClose={onCloseOrphan} />
        </div>
        <div className="flex-1 min-w-0" />
        <div className="flex-shrink-0 flex items-center relative" ref={branchDropdownRef}>
          {currentBranch && (
            <div
              className="mr-2 flex items-center"
              style={{
                background: "var(--theme-bg-surface)",
                border: "1px solid var(--theme-border)",
                borderRadius: 6,
                padding: 2,
              }}
            >
              <button
                onClick={() => onRunCommand?.("branch -o")}
                className="[-webkit-app-region:no-drag] flex items-center justify-center w-5 h-5 transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                style={{ color: "var(--theme-accent)", borderRadius: 4 }}
                title="Open origin (⌘O)"
              >
                <CloudArrowUpIcon size={14} weight="bold" />
              </button>
            </div>
          )}
          {locStats && currentBranch && (locStats.all.add > 0 || locStats.all.del > 0) && (
            <div
              className="mr-2 flex items-center gap-1 text-xs font-mono tabular-nums"
              title={
                locStats.uncommitted.add > 0 || locStats.uncommitted.del > 0
                  ? `Total: +${locStats.all.add} / -${locStats.all.del} (uncommitted in parens)`
                  : `+${locStats.all.add} / -${locStats.all.del} since default branch`
              }
            >
              <span style={{ color: "var(--theme-success, #98c379)" }}>
                +{locStats.all.add}
                {(locStats.uncommitted.add > 0 || locStats.uncommitted.del > 0) && (
                  <span style={{ color: "var(--theme-fg-faint)" }}>
                    {" "}(+{locStats.uncommitted.add})
                  </span>
                )}
              </span>
              <span style={{ color: "var(--theme-fg-faint)" }}>/</span>
              <span style={{ color: "var(--theme-error, #e06c75)" }}>
                -{locStats.all.del}
                {(locStats.uncommitted.add > 0 || locStats.uncommitted.del > 0) && (
                  <span style={{ color: "var(--theme-fg-faint)" }}>
                    {" "}(-{locStats.uncommitted.del})
                  </span>
                )}
              </span>
            </div>
          )}
          {hasChanges && currentBranch && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setChangesCommit(null);
                openChanges();
                loadChangedFiles();
              }}
              className="[-webkit-app-region:no-drag] mr-1 flex-shrink-0 p-1 rounded-full"
              style={{ cursor: "pointer" }}
              title="Uncommitted changes"
            >
              <div
                className="w-2 h-2 rounded-full"
                style={{ background: "var(--theme-accent)" }}
              />
            </button>
          )}
          {branchesLoading && !currentBranch ? (
            <div
              className="[-webkit-app-region:no-drag] flex items-center gap-1 px-2 py-0.5"
              style={{ color: "var(--theme-fg-muted)" }}
            >
              <SpinnerIcon size={12} className="animate-spin" />
            </div>
          ) : currentBranch ? (
            <button
              onClick={() => {
                setBranchDropdownOpen(!branchDropdownOpen);
                setBranchFilter("");
              }}
              className="[-webkit-app-region:no-drag] flex items-center gap-1 px-2 py-0.5 rounded-md transition-colors cursor-pointer"
              style={{ color: "var(--theme-accent)", border: "1px solid var(--theme-border)" }}
            >
              {currentBranchInfo?.hasRemote ? (
                <CloudCheckIcon size={10} style={{ color: "var(--theme-accent)" }} />
              ) : (
                <CloudSlashIcon size={10} className="text-pink-500" />
              )}
              {currentBranchInfo?.isWorktree && (
                <TreeStructureIcon size={10} className="text-amber-400" />
              )}
              <span>{currentBranch}</span>
              <CaretDownIcon size={10} className={`transition-transform ${branchDropdownOpen ? "rotate-180" : ""}`} />
            </button>
          ) : null}

          {/* Branch dropdown */}
          {branchDropdownOpen && (
            <div className="[-webkit-app-region:no-drag] absolute top-full right-0 mt-1 w-64 rounded-md shadow-xl z-50 overflow-hidden" style={{ background: "var(--theme-bg-widget)", border: "1px solid var(--theme-border)", animation: "branchSlideIn 0.15s ease-out" }}>
              <div className="p-1.5" style={{ borderBottom: "1px solid var(--theme-border)" }}>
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
                  className="w-full text-xs px-2 py-1 rounded outline-none"
                  style={{ background: "var(--theme-bg-input)", color: "var(--theme-fg)" }}
                />
              </div>
              <div className="max-h-64 overflow-y-auto overflow-x-hidden">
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
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer"
                      style={{ color: "var(--theme-fg)", animation: `branchSlideIn 0.18s ease-out both`, animationDelay: `${Math.min(i, 15) * 20}ms` }}
                      onMouseEnter={(e) => e.currentTarget.style.background = "var(--theme-bg-hover)"}
                      onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
                    >
                      <div className="flex items-center leading-none" style={{ width: 12 }}>
                        {branch.hasRemote ? (
                          <CloudCheckIcon size={9} style={{ color: "var(--theme-accent)" }} />
                        ) : (
                          <CloudSlashIcon size={9} className="text-pink-500" />
                        )}
                      </div>
                      <span className="truncate grow">{branch.name}</span>
                        {branch.isWorktree && (
                          <TreeStructureIcon size={9} className="text-amber-400" />
                        )}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
        <div className="flex-shrink-0 relative">
          <button
            ref={commandTriggerRef}
            onClick={() => {
              if (resultsOpen) {
                onResultsClose();
              } else {
                onResultsOpen();
              }
            }}
            className="[-webkit-app-region:no-drag] flex items-center justify-center w-6 h-6 transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg-muted)", borderRadius: 4 }}
            title="Open command palette (⌘T)"
          >
            <TerminalIcon size={16} weight="bold" />
          </button>
        </div>
        <ResultsDropdown
          open={resultsOpen}
          onClose={() => {
            onResultsClose();
            inputRef.current?.blur();
          }}
          triggerRef={commandTriggerRef}
          cmd={cmd}
          loading={loading}
          directory={directory}
          onChange={onCmdChange}
          onSubmit={onCmdSubmit}
          inputRef={inputRef}
          query={query}
          settings={settings}
          status={status}
          results={results}
          metadata={metadata}
          onRunCommand={onRunCommand}
        />

        {/* Three-dots menu */}
        <div className="flex-shrink-0 relative" ref={menuRef}>
          <button
            onClick={() => setMenuOpen(!menuOpen)}
            className="[-webkit-app-region:no-drag] flex items-center justify-center w-6 h-6 transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg-muted)", borderRadius: 4 }}
          >
            <DotsThreeVerticalIcon size={16} weight="bold" />
          </button>

          {menuOpen && (
            <div className="[-webkit-app-region:no-drag] absolute top-full right-0 mt-1 w-44 rounded-md shadow-xl z-50 overflow-hidden" style={{ background: "var(--theme-bg-widget)", border: "1px solid var(--theme-border)" }}>
              <button
                onClick={() => {
                  openSettings();
                  setMenuOpen(false);
                }}
                className="theme-menu-item w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer"
              >
                <GearIcon size={14} style={{ color: "var(--theme-fg-muted)" }} className="flex-shrink-0" />
                <span className="flex-1" style={{ color: "var(--theme-fg)" }}>Settings</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
