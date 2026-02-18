import React, { useEffect, useRef, useState } from "react";
import { useAtom } from "jotai";
import { TabBar } from "./TabBar";
import { CommandInput } from "./CommandInput";
import { ResultsDropdown } from "./ResultsDropdown";
import type { Tab } from "../../types/app";
import {
  CaretDownIcon,
  CaretRightIcon,
  CloudCheckIcon,
  CloudSlashIcon,
  TreeStructureIcon,
  DotsThreeVerticalIcon,
  PaintBrushIcon,
  CheckIcon,
  GearIcon,
  KeyboardIcon,
  SpinnerIcon,
  CodeIcon,
} from "@phosphor-icons/react";
import { useSetAtom } from "jotai";
import { themeAtom } from "../../stores/themeStore";
import { openFileAtom, openSettingsAtom } from "../../stores/editorStore";
import { THEME_REGISTRY } from "../../services/monaco/monacoSetup";
import { DEFAULT_KEYBINDINGS } from "../../services/keybindings/keybindings";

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
  onBranchSelect: (branch: string) => void;
  statusMessage?: string;
  onTabClick: (tab: Tab) => void;
  onTabRemove: (e: React.MouseEvent<HTMLButtonElement>, tab: Tab) => void;
  onTabReorder: (tabs: Tab[]) => void;
  cmd: string;
  loading: boolean;
  onCmdChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onCmdSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onRunCommand?: (cmd: string) => void;
  inputRef: React.RefObject<HTMLInputElement>;
  resultsOpen: boolean;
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
  onBranchSelect,
  statusMessage: _statusMessage,
  onTabClick,
  onTabRemove,
  onTabReorder,
  cmd,
  loading,
  onCmdChange,
  onCmdSubmit,
  onRunCommand,
  inputRef,
  resultsOpen,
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
  const [themeSubmenuOpen, setThemeSubmenuOpen] = useState(false);
  const [themeFilter, setThemeFilter] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);
  const themeFilterRef = useRef<HTMLInputElement>(null);
  const [theme, setTheme] = useAtom(themeAtom);
  const openFile = useSetAtom(openFileAtom);
  const openSettings = useSetAtom(openSettingsAtom);
  const [inputVisible, setInputVisible] = useState(false);
  const inputWrapperRef = useRef<HTMLDivElement>(null);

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

  // Track input focus for results dropdown visibility
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const onFocus = () => setInputVisible(true);
    const onBlur = () => setTimeout(() => setInputVisible(false), 150);
    input.addEventListener("focus", onFocus);
    input.addEventListener("blur", onBlur);
    return () => {
      input.removeEventListener("focus", onFocus);
      input.removeEventListener("blur", onBlur);
    };
  }, [inputRef]);

  // Close menu on outside click
  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setThemeSubmenuOpen(false);
        setThemeFilter("");
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [menuOpen]);

  // Focus theme filter when submenu opens
  useEffect(() => {
    if (themeSubmenuOpen) {
      themeFilterRef.current?.focus();
    }
  }, [themeSubmenuOpen]);

  const filteredBranches = branches.filter(
    (b) => b.name !== currentBranch && b.name.toLowerCase().includes(branchFilter.toLowerCase())
  );

  const themeEntries = Object.entries(THEME_REGISTRY);
  const filteredThemes = themeEntries.filter(([, { label }]) =>
    label.toLowerCase().includes(themeFilter.toLowerCase())
  );

  return (
    <div className="[-webkit-app-region:drag] sticky top-0 z-10 p-2 rounded-md grid gap-2 relative">
      <div className="flex items-center gap-2">
        <div className="flex-shrink-0">
          <TabBar
            tabs={tabs}
            currentDirectory={directory}
            onTabClick={onTabClick}
            onTabRemove={onTabRemove}
            onTabReorder={onTabReorder}
          />
        </div>
        <div className="flex-1 min-w-0" />
        <div className="flex-shrink-0 flex items-center relative" ref={branchDropdownRef}>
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
              style={{ color: "var(--theme-accent)" }}
            >
              <span>{currentBranch}</span>
              <CaretDownIcon size={10} className={`transition-transform ${branchDropdownOpen ? "rotate-180" : ""}`} />
            </button>
          ) : null}

          {/* Branch dropdown */}
          {branchDropdownOpen && (
            <div className="[-webkit-app-region:no-drag] absolute top-full right-0 mt-1 w-64 rounded-md shadow-xl z-50 overflow-hidden" style={{ background: "var(--theme-bg-widget)", border: "1px solid var(--theme-border)" }}>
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
              <div className="max-h-64 overflow-y-auto">
                {branchesLoading ? (
                  <div className="flex items-center gap-2 px-3 py-2 text-xs" style={{ color: "var(--theme-fg-faint)" }}>
                    <SpinnerIcon size={12} className="animate-spin" />
                    <span>Loading branches...</span>
                  </div>
                ) : filteredBranches.length === 0 ? (
                  <div className="px-3 py-2 text-xs" style={{ color: "var(--theme-fg-faint)" }}>No branches found</div>
                ) : (
                  filteredBranches.map((branch) => (
                    <button
                      key={branch.name}
                      onClick={() => {
                        onBranchSelect(branch.name);
                        setBranchDropdownOpen(false);
                        setBranchFilter("");
                      }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer"
                      style={{ color: "var(--theme-fg)" }}
                      onMouseEnter={(e) => e.currentTarget.style.background = "var(--theme-bg-hover)"}
                      onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
                    >
                      {branch.hasRemote ? (
                        <CloudCheckIcon size={14} className="flex-shrink-0" style={{ color: "var(--theme-accent)" }} />
                      ) : (
                        <CloudSlashIcon size={14} className="text-pink-500 flex-shrink-0" />
                      )}
                      {branch.isWorktree && (
                        <TreeStructureIcon size={10} className="text-amber-400 flex-shrink-0" />
                      )}
                      <span className="truncate">{branch.name}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
        <div className="[-webkit-app-region:no-drag] relative" ref={inputWrapperRef} style={{ width: 300 }}>
          <CommandInput
            cmd={cmd}
            loading={loading}
            directory={directory}
            onChange={onCmdChange}
            onSubmit={onCmdSubmit}
            inputRef={inputRef}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                inputRef.current?.blur();
              }
            }}
          />
          <ResultsDropdown
            open={resultsOpen}
            onClose={() => {
              onResultsClose();
              inputRef.current?.blur();
            }}
            inputRef={inputRef}
            query={query}
            settings={settings}
            status={status}
            results={results}
            metadata={metadata}
            onRunCommand={onRunCommand}
          />
        </div>

        {/* Three-dots menu */}
        <div className="flex-shrink-0 relative" ref={menuRef}>
          <button
            onClick={() => {
              setMenuOpen(!menuOpen);
              if (menuOpen) {
                setThemeSubmenuOpen(false);
                setThemeFilter("");
              }
            }}
            className="[-webkit-app-region:no-drag] flex items-center justify-center w-6 h-6 transition-colors cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg-muted)", borderRadius: 4 }}
          >
            <DotsThreeVerticalIcon size={16} weight="bold" />
          </button>

          {menuOpen && !themeSubmenuOpen && (
            <div className="[-webkit-app-region:no-drag] absolute top-full right-0 mt-1 w-44 rounded-md shadow-xl z-50 overflow-hidden" style={{ background: "var(--theme-bg-widget)", border: "1px solid var(--theme-border)" }}>
              <button
                onClick={() => {
                  setThemeSubmenuOpen(true);
                  setThemeFilter("");
                }}
                className="theme-menu-item w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer"
              >
                <PaintBrushIcon size={14} className="text-amber-400 flex-shrink-0" />
                <span className="flex-1" style={{ color: "var(--theme-fg)" }}>Themes</span>
                <CaretRightIcon size={10} style={{ color: "var(--theme-fg-faint)" }} />
              </button>
              <button
                onClick={async () => {
                  const existing = await window.store.read("keybindings.json");
                  if (!Array.isArray(existing) || existing.length === 0) {
                    await window.store.write("keybindings.json", DEFAULT_KEYBINDINGS);
                  }
                  const keybindingsPath = await window.store.path("keybindings.json");
                  openFile(keybindingsPath);
                  setMenuOpen(false);
                }}
                className="theme-menu-item w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer"
              >
                <KeyboardIcon size={14} style={{ color: "var(--theme-fg-muted)" }} className="flex-shrink-0" />
                <span className="flex-1" style={{ color: "var(--theme-fg)" }}>Keybindings</span>
              </button>
              <button
                onClick={() => {
                  openSettings();
                  setMenuOpen(false);
                }}
                className="theme-menu-item w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer"
              >
                <CodeIcon size={14} style={{ color: "var(--theme-fg-muted)" }} className="flex-shrink-0" />
                <span className="flex-1" style={{ color: "var(--theme-fg)" }}>Code</span>
              </button>
              <button
                onClick={async () => {
                  const settingsPath = await window.store.path("settings.json");
                  openFile(settingsPath);
                  setMenuOpen(false);
                }}
                className="theme-menu-item w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer"
              >
                <GearIcon size={14} style={{ color: "var(--theme-fg-muted)" }} className="flex-shrink-0" />
                <span className="flex-1" style={{ color: "var(--theme-fg)" }}>View Settings</span>
              </button>
            </div>
          )}

          {menuOpen && themeSubmenuOpen && (
            <div className="[-webkit-app-region:no-drag] absolute top-full right-0 mt-1 w-56 rounded-md shadow-xl z-50 overflow-hidden" style={{ background: "var(--theme-bg-widget)", border: "1px solid var(--theme-border)" }}>
              <div className="p-1.5" style={{ borderBottom: "1px solid var(--theme-border)" }}>
                <input
                  ref={themeFilterRef}
                  type="text"
                  value={themeFilter}
                  onChange={(e) => setThemeFilter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setThemeSubmenuOpen(false);
                      setThemeFilter("");
                    } else if (e.key === "Enter" && filteredThemes.length > 0) {
                      setTheme(filteredThemes[0][0]);
                      setMenuOpen(false);
                      setThemeSubmenuOpen(false);
                      setThemeFilter("");
                    }
                  }}
                  placeholder="Filter themes..."
                  className="w-full text-xs px-2 py-1 rounded outline-none"
                  style={{ background: "var(--theme-bg-input)", color: "var(--theme-fg)" }}
                />
              </div>
              <div className="max-h-64 overflow-y-auto">
                {filteredThemes.length === 0 ? (
                  <div className="px-3 py-2 text-xs" style={{ color: "var(--theme-fg-faint)" }}>No themes found</div>
                ) : (
                  filteredThemes.map(([key, { label }]) => (
                    <button
                      key={key}
                      onClick={() => {
                        setTheme(key);
                        setMenuOpen(false);
                        setThemeSubmenuOpen(false);
                        setThemeFilter("");
                      }}
                      className="theme-menu-item w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer"
                    >
                      {key === theme ? (
                        <CheckIcon size={12} style={{ color: "var(--theme-accent)" }} className="flex-shrink-0" />
                      ) : (
                        <span className="w-3 flex-shrink-0" />
                      )}
                      <span className="truncate" style={{ color: "var(--theme-fg)" }}>{label}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
