import { useLayoutEffect, useRef, useState } from "react";
import { PulseDots, WAITING_CYAN } from "../PulseDots";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  setActiveGroupAtom,
  switchTabAtom,
  closeTabAtom,
  saveFileAtom,
  moveTabToGroupAtom,
  reorderTabAtom,
  splitWithTabAtom,
  reloadExternalChangeAtom,
  dismissExternalChangeAtom,
  diffExternalChangeAtom,
  termInfoAtom,
  renameTerminalAtom,
  termBg,
  isPanelMode,
  panelTabLabel,
  liveColumnsDirAtom,
  FLEET_DIR,
} from "../../stores/editorStore";
import { enterFleetAtom } from "../../stores/fleetStore";
import { BOLT_PAGES } from "./EmptyState";
import type { EditorGroup as EditorGroupData, PanelMode } from "../../stores/editorStore";
import { MonacoEditor } from "./MonacoEditor";
import { TerminalTab } from "./TerminalTab";
import { TermGraphSplit } from "./TermGraphPanel";
import { NotesStrip } from "./NotesStrip";
import { JobCards } from "./JobCards";
import { TerminalMenu } from "./TerminalMenu";
import { SettingsTab } from "./SettingsTab";
import { RepoConfigTab } from "./RepoConfigTab";
import { DebugTab } from "./DebugTab";
import { ImageTab } from "./ImageTab";
import { ChangesTab } from "./ChangesTab";
import { BoltTab } from "./BoltTab";
import { BoltManagerPage } from "./BoltManagerPage";
import { WebTab } from "./WebTab";
import { FleetPage } from "./FleetPage";
import { TranscriptsPage } from "./TranscriptsPage";
import { Breadcrumbs } from "./Breadcrumbs";
import { ErrorBoundary } from "../ErrorBoundary";
import { FloppyDisk, X, Terminal, GearSix, Bug, FileImage, GitDiff as GitDiffIcon, ArrowClockwise, Graph as GraphIcon, Globe, Link as LinkIcon } from "@phosphor-icons/react";

// GitHub PR/compare URLs read better as "PR #412" than as a 90-char path.
export const webTabLabel = (url: string) => {
  if (!url) return "New Tab";
  try {
    const { hostname, pathname } = new URL(url);
    const pr = pathname.match(/\/pull\/(\d+)/);
    if (pr) return `PR #${pr[1]}`;
    if (pathname.includes("/compare/")) return "Compare";
    return hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

// Icon + badge color per panel tab type, shared by the editor tab bar and the
// workspaces sidebar chips so the two can never disagree about a tab's identity.
// Colors are literal hex (like TabBar's TAB_COLORS) — they identify a type, not
// a theme role, and must stay clear of termBg's amber/accent/green.
export const PANEL_ICONS: Record<PanelMode, { Icon: typeof GearSix; color: string }> = {
  settings: { Icon: GearSix, color: "#94a3b8" },
  debug: { Icon: Bug, color: "#fb7185" },
  changes: { Icon: GitDiffIcon, color: "#c084fc" },
  bolt: { Icon: GraphIcon, color: "#2dd4bf" },
  image: { Icon: FileImage, color: "#f472b6" },
  repoConfig: { Icon: LinkIcon, color: "#60a5fa" },
};

// Status-colored icon + live label for a terminal tab. Subscribes to the status
// atom itself so the 1.5s poll re-renders only this label, not the whole group
// (which holds the Monaco editors).
function TerminalTabInfo({
  tabId,
  sessionId,
  cwd,
  name,
  savedLabel,
}: {
  tabId: string;
  sessionId: string;
  cwd: string;
  name?: string;
  savedLabel?: string;
}) {
  const info = useAtomValue(termInfoAtom(sessionId));
  const renameTerminal = useSetAtom(renameTerminalAtom);
  const [editing, setEditing] = useState(false);
  const status = info?.status ?? "idle";
  const live = info?.label?.trim() || savedLabel?.trim();
  const label = [name, live].filter(Boolean).join(" · ") || `Terminal: ${cwd.split("/").pop() || ""}`;
  return (
    <>
      <span
        className={`flex items-center justify-center flex-shrink-0 rounded-[3px] relative`}
        style={{ width: 14, height: 14, background: info?.needsInput ? WAITING_CYAN : termBg(status), color: "var(--theme-bg)" }}
      >
        <Terminal size={10} weight="bold" />
        <PulseDots on={status === "agent" || !!info?.needsInput} waiting={info?.needsInput} />
      </span>
      {editing ? (
        <input
          autoFocus
          defaultValue={name ?? ""}
          placeholder="Name"
          className="text-sm w-[160px] bg-transparent outline-none"
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => {
            renameTerminal({ tabId, name: e.currentTarget.value });
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") e.currentTarget.value = name ?? "";
            if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
          }}
        />
      ) : (
        <span className="text-sm truncate max-w-[160px]" title={cwd} onDoubleClick={() => setEditing(true)}>
          {label}
        </span>
      )}
    </>
  );
}

interface EditorGroupProps {
  group: EditorGroupData;
  isActive: boolean;
  joinsLeft: boolean;
  isLast: boolean;
}

export function EditorGroup({ group, isActive, joinsLeft, isLast }: EditorGroupProps) {
  const onBolt = useAtomValue(liveColumnsDirAtom) === FLEET_DIR;
  const enterFleet = useSetAtom(enterFleetAtom);
  const [, setActiveGroup] = useAtom(setActiveGroupAtom);
  const [, switchTab] = useAtom(switchTabAtom);
  const [, closeTab] = useAtom(closeTabAtom);
  const [, saveFile] = useAtom(saveFileAtom);
  const [, moveTab] = useAtom(moveTabToGroupAtom);
  const [, reorderTab] = useAtom(reorderTabAtom);
  const [, splitWithTab] = useAtom(splitWithTabAtom);
  const [, reloadExternalChange] = useAtom(reloadExternalChangeAtom);
  const [, dismissExternalChange] = useAtom(dismissExternalChangeAtom);
  const [, diffExternalChange] = useAtom(diffExternalChangeAtom);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [contentDragOver, setContentDragOver] = useState(false);
  const tabRefs = useRef<(HTMLDivElement | null)[]>([]);
  const stripRef = useRef<HTMLDivElement>(null);

  // One underline that slides between tabs instead of eleven that blink.
  // Measured in the strip's content coordinates so it scrolls with the tabs.
  const [underline, setUnderline] = useState<{ left: number; width: number; bottom: number } | null>(null);
  useLayoutEffect(() => {
    const strip = stripRef.current;
    const el = tabRefs.current[group.activeIndex];
    if (!strip || !el) {
      setUnderline(null);
      return;
    }
    const measure = () => {
      const er = el.getBoundingClientRect();
      const sr = strip.getBoundingClientRect();
      // Measured, not hardcoded — the tab's my-0.5 lifts it off the strip floor.
      const next = {
        left: er.left - sr.left + strip.scrollLeft + 3,
        width: er.width - 6,
        bottom: sr.bottom - er.bottom,
      };
      setUnderline((prev) =>
        prev && prev.left === next.left && prev.width === next.width && prev.bottom === next.bottom
          ? prev
          : next
      );
    };
    measure();
    // Observe the tab, not the strip: TerminalTabInfo re-renders alone on the
    // 1.5s poll, so a label can resize without EditorGroup ever re-rendering.
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(strip);
    return () => ro.disconnect();
  }, [group.activeIndex, group.tabs]);

  const activeTab =
    group.activeIndex >= 0 && group.activeIndex < group.tabs.length
      ? group.tabs[group.activeIndex]
      : null;

  const showSave = activeTab?.isDirty && activeTab?.mode === "file";

  const handleTabClick = (index: number) => {
    if (!isActive) setActiveGroup(group.id);
    switchTab(index);
  };

  const handleTabClose = (e: React.MouseEvent, index: number) => {
    e.stopPropagation();
    if (!isActive) setActiveGroup(group.id);
    closeTab(index);
  };

  const handleSave = () => {
    if (!isActive) setActiveGroup(group.id);
    if (activeTab) saveFile(activeTab.id);
  };

  // --- Drag-and-drop ---

  const handleDragStart = (e: React.DragEvent, index: number) => {
    e.dataTransfer.setData(
      "application/editor-tab",
      JSON.stringify({ fromGroupId: group.id, tabIndex: index, tabId: group.tabs[index].id })
    );
    e.dataTransfer.effectAllowed = "move";
  };

  const calcDropIndex = (e: React.DragEvent, tabIndex: number): number => {
    const el = tabRefs.current[tabIndex];
    if (!el) return tabIndex;
    const rect = el.getBoundingClientRect();
    const midX = rect.left + rect.width / 2;
    return e.clientX < midX ? tabIndex : tabIndex + 1;
  };

  const handleTabDragOver = (e: React.DragEvent, tabIndex: number) => {
    if (!e.dataTransfer.types.includes("application/editor-tab")) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    setDropIndex(calcDropIndex(e, tabIndex));
  };

  const handleBarDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("application/editor-tab")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    // If dragging over empty space after tabs, drop at end
    if (dropIndex === null) {
      setDropIndex(group.tabs.length);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    // Only clear if leaving the tab bar entirely
    const bar = e.currentTarget;
    const related = e.relatedTarget as Node | null;
    if (related && bar.contains(related)) return;
    setDropIndex(null);
  };

  const handleDrop = (e: React.DragEvent) => {
    const idx = dropIndex;
    setDropIndex(null);
    const raw = e.dataTransfer.getData("application/editor-tab");
    if (!raw) return;
    e.preventDefault();
    const { fromGroupId, tabIndex } = JSON.parse(raw) as {
      fromGroupId: string;
      tabIndex: number;
      tabId: string;
    };

    if (fromGroupId === group.id) {
      // Intra-group reorder
      if (idx === null) return;
      let toIndex = idx;
      // Adjust target for same-group: if dragging forward, account for removal
      if (toIndex > tabIndex) toIndex--;
      if (toIndex !== tabIndex) {
        reorderTab({ groupId: group.id, fromIndex: tabIndex, toIndex });
      }
    } else {
      // Cross-group move
      moveTab({ fromGroupId, tabIndex, toGroupId: group.id, insertIndex: idx ?? undefined });
    }
  };

  return (
    <div
      data-editor-group={group.id}
      tabIndex={-1}
      className="flex flex-col h-full outline-none"
      style={{ background: "var(--theme-bg)" }}
      onMouseDown={() => {
        if (!isActive) setActiveGroup(group.id);
      }}
      onFocus={() => {
        if (!isActive) setActiveGroup(group.id);
      }}
    >
      {/* Tab bar */}
      <div
        className="flex items-center min-h-[34px]"
        style={{ background: "var(--theme-bg-lighter)", borderBottom: "1px solid var(--theme-border)" }}
        onDragOver={handleBarDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div
          ref={stripRef}
          data-hint-group="editor-tabs"
          className="flex items-center flex-1 min-w-0 overflow-x-auto flex-nowrap relative"
        >
          {group.tabs.map((tab, index) => {
            const isTabActive = index === group.activeIndex;
            const fileName = tab.filePath.split("/").pop() || "Untitled";
            const label =
              tab.mode === "diff"
                ? `Diff: ${fileName}`
                : tab.mode === "terminal"
                  ? `Terminal: ${fileName}`
                  : tab.mode === "fleet"
                    ? "Board"
                    : tab.mode === "boltManager"
                      ? "Scripts"
                    : tab.mode === "transcripts"
                      ? "Transcripts"
                    : tab.mode === "web"
                      ? webTabLabel(tab.url || "")
                      : isPanelMode(tab.mode)
                        ? panelTabLabel(tab.mode, tab.filePath)
                        : fileName;
            const PanelIcon = isPanelMode(tab.mode) ? PANEL_ICONS[tab.mode].Icon : null;

            return (
              <div key={tab.id} className="flex items-center relative flex-shrink-0">
                {/* Drop indicator before this tab */}
                {dropIndex === index && (
                  <div className="absolute left-0 top-1 bottom-1 w-0.5 z-10 rounded-full" style={{ background: "var(--theme-accent)" }} />
                )}
                <div
                  ref={(el) => { tabRefs.current[index] = el; }}
                  draggable
                  onDragStart={(e) => handleDragStart(e, index)}
                  onDragOver={(e) => handleTabDragOver(e, index)}
                  onClick={() => handleTabClick(index)}
                  className="relative flex items-center gap-1.5 px-3 pt-2 pb-2.5 my-0.5 mx-0.5 cursor-pointer flex-shrink-0 select-none"
                  style={isTabActive ? {
                    borderRadius: 4,
                    background: "var(--theme-bg)",
                    color: "var(--theme-fg)",
                  } : {
                    borderRadius: 4,
                    background: "transparent",
                    color: "var(--theme-fg-faint)",
                  }}
                >
                  {tab.mode === "terminal" ? (
                    <TerminalTabInfo
                      tabId={tab.id}
                      sessionId={tab.terminalSessionId || ""}
                      cwd={tab.filePath}
                      name={tab.terminalName}
                      savedLabel={tab.terminalLabel}
                    />
                  ) : (
                    <>
                      {PanelIcon && <PanelIcon size={12} className="flex-shrink-0" />}
                      {tab.mode === "web" && (
                        <Globe size={12} className="flex-shrink-0" />
                      )}
                      {tab.isDirty && (
                        <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: "var(--theme-accent)" }} />
                      )}
                      {tab.externallyChanged && (
                        <ArrowClockwise size={12} className="flex-shrink-0" style={{ color: "#f59e0b" }} />
                      )}
                      <span className="text-sm truncate max-w-[120px]" title={tab.filePath}>
                        {label}
                      </span>
                    </>
                  )}
                  <button
                    data-hint-group="row-controls"
                    onClick={(e) => handleTabClose(e, index)}
                    className="ml-1 p-0.5 cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
                    style={{ color: "var(--theme-fg-faint)", borderRadius: 4 }}
                  >
                    <X size={10} />
                  </button>
                </div>
                {/* Drop indicator after the last tab */}
                {dropIndex === index + 1 && index === group.tabs.length - 1 && (
                  <div className="absolute right-0 top-1 bottom-1 w-0.5 z-10 rounded-full" style={{ background: "var(--theme-accent)" }} />
                )}
              </div>
            );
          })}
          {underline && (
            <span
              aria-hidden
              className="pointer-events-none absolute rounded-full"
              style={{
                left: underline.left,
                width: underline.width,
                bottom: underline.bottom,
                height: 2,
                background: "var(--theme-accent)",
                transition: "left 200ms var(--ease-spring-soft), width 200ms var(--ease-spring-soft)",
              }}
            />
          )}
        </div>
        {showSave && (
          <div className="flex items-center px-2 flex-shrink-0">
            <button
              onClick={handleSave}
              className="p-1 cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
              style={{ color: "var(--theme-fg-muted)", borderRadius: 4 }}
              title="Save (Cmd+S)"
            >
              <FloppyDisk size={14} />
            </button>
          </div>
        )}
        {onBolt && isLast && (
          <div data-hint-group="editor-tabs" className="flex items-center gap-0.5 px-2 flex-shrink-0">
            {BOLT_PAGES.map(({ label, page, icon: PageIcon }) => (
              <button
                key={page}
                onClick={() => enterFleet(page)}
                className="p-1 cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
                style={{ color: "var(--theme-fg-muted)", borderRadius: 4 }}
                title={label}
              >
                <PageIcon size={14} />
              </button>
            ))}
          </div>
        )}
      </div>
      {/* Breadcrumbs */}
      {activeTab?.mode === "file" && activeTab.filePath && <Breadcrumbs tab={activeTab} />}
      {/* External change banner */}
      {activeTab?.externallyChanged && (
        <div
          className="flex items-center gap-2 px-3 py-1.5 text-sm flex-shrink-0"
          style={{ background: "color-mix(in srgb, #f59e0b 12%, var(--theme-bg))", borderBottom: "1px solid color-mix(in srgb, #f59e0b 30%, var(--theme-border))" }}
        >
          <ArrowClockwise size={14} style={{ color: "#f59e0b" }} />
          <span style={{ color: "var(--theme-fg)" }}>This file has been changed on disk</span>
          <div className="ml-auto flex items-center gap-1">
            <button
              className="px-2 py-0.5 text-xs rounded cursor-pointer transition-colors"
              style={{ background: "#f59e0b", color: "#000" }}
              onClick={() => reloadExternalChange(activeTab.id)}
            >
              Reload
            </button>
            <button
              className="px-2 py-0.5 text-xs rounded cursor-pointer transition-colors"
              style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)" }}
              onClick={() => diffExternalChange(activeTab.id)}
            >
              Diff
            </button>
            <button
              className="px-2 py-0.5 text-xs rounded cursor-pointer transition-colors"
              style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg-muted)" }}
              onClick={() => dismissExternalChange(activeTab.id)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
      {/* Content area */}
      <div
        data-tab-hint={activeTab?.id || group.id}
        data-hint-group="editor-view"
        tabIndex={-1}
        className="flex-1 overflow-hidden relative outline-none"
        onClick={(e) => {
          if (!isActive) setActiveGroup(group.id);
          const el = e.target as HTMLElement;
          // Monaco (EditContext mode) and xterm focus their own surface on click.
          // Re-grabbing focus here lands on Monaco's IME textarea instead of its
          // .native-edit-context surface, which blurs the editor and drops the caret.
          if (el.closest(".monaco-editor, .xterm")) return;
          // Don't yank focus off a control the user actually clicked — doing so
          // closes native <select> dropdowns and drops focus from toggles/inputs
          // in non-editor tabs (Settings, Changes).
          if (
            el.closest(
              "input, select, textarea, button, a, label, [contenteditable], [role='button'], [role='checkbox'], [role='switch'], [role='menuitem'], [role='tab'], [role='combobox'], [role='listbox']",
            )
          )
            return;
          const container = e.currentTarget;
          // Every tab in the group stays mounted, so the first match is often a
          // hidden tab's editor — skip anything not actually on screen.
          const target = [
            ...container.querySelectorAll<HTMLElement>(
              ".monaco-editor .native-edit-context, .monaco-editor textarea, .xterm textarea, textarea, input"
            ),
          ].find((el) => el.checkVisibility({ visibilityProperty: true }));
          target?.focus();
        }}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("application/editor-tab")) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setContentDragOver(true);
        }}
        onDragLeave={(e) => {
          const related = e.relatedTarget as Node | null;
          if (related && e.currentTarget.contains(related)) return;
          setContentDragOver(false);
        }}
        onDrop={(e) => {
          setContentDragOver(false);
          const raw = e.dataTransfer.getData("application/editor-tab");
          if (!raw) return;
          e.preventDefault();
          const { fromGroupId, tabIndex } = JSON.parse(raw) as {
            fromGroupId: string;
            tabIndex: number;
          };
          splitWithTab({ fromGroupId, tabIndex });
        }}
      >
        <div
          data-hint-group="editor-column"
          data-selectable
          onClick={() => handleTabClick(group.activeIndex)}
          className="absolute left-1/2 top-1/2 w-1 h-1 pointer-events-none"
        />
        <ErrorBoundary>
          {activeTab?.mode === "settings" && <SettingsTab />}
          {activeTab?.mode === "debug" && <DebugTab />}
          {activeTab?.mode === "changes" && <ChangesTab />}
          {activeTab?.mode === "repoConfig" && <RepoConfigTab />}
          {activeTab?.mode === "image" && <ImageTab tab={activeTab} />}
          {group.tabs
            .filter((tab) => tab.mode === "file" || tab.mode === "diff")
            .map((tab) => (
              <MonacoEditor
                key={tab.id}
                tab={tab}
                visible={activeTab?.id === tab.id}
                groupActive={isActive}
              />
            ))}
          {/* Always mounted like Monaco/terminals — unmounting a webview destroys
              its guest page, so a tab switch would reload GitHub and wipe history. */}
          {/* Always mounted: the canvas holds a live React Flow instance and a session
              poll, and unmounting would clear the selection the CLI is showing. */}
          {group.tabs
            .filter((tab) => tab.mode === "bolt")
            .map((tab) => (
              <BoltTab key={tab.id} visible={activeTab?.id === tab.id} groupActive={isActive} />
            ))}
          {group.tabs
            .filter((tab) => tab.mode === "boltManager")
            .map((tab) => (
              <BoltManagerPage key={tab.id} visible={activeTab?.id === tab.id} />
            ))}
          {group.tabs
            .filter((tab) => tab.mode === "transcripts")
            .map((tab) => (
              <TranscriptsPage key={tab.id} visible={activeTab?.id === tab.id} />
            ))}
          {/* Always mounted: a remount would re-parent the borrowed xterms and drop the chat. */}
          {group.tabs
            .filter((tab) => tab.mode === "fleet")
            .map((tab) => (
              <FleetPage key={tab.id} visible={activeTab?.id === tab.id} />
            ))}
          {group.tabs
            .filter((tab) => tab.mode === "web")
            .map((tab) => (
              <WebTab key={tab.id} tab={tab} visible={activeTab?.id === tab.id} groupActive={isActive} />
            ))}
          {group.tabs
            .filter((tab) => tab.mode === "terminal" && tab.terminalSessionId)
            .map((tab) => {
              const tabIndex = group.tabs.indexOf(tab);
              const visible = activeTab?.id === tab.id;
              return (
                <TermGraphSplit
                  key={tab.id}
                  termId={tab.terminalSessionId!}
                  cwd={tab.filePath}
                  visible={visible}
                  joinsLeft={joinsLeft}
                  joinsRight={!isLast}
                  below={
                    <>
                      <JobCards termId={tab.terminalSessionId!} visible={visible} />
                      <NotesStrip termId={tab.terminalSessionId!} cwd={tab.filePath} />
                    </>
                  }
                >
                  <TerminalTab
                    sessionId={tab.terminalSessionId!}
                    visible={visible}
                    groupActive={isActive}
                    cwd={tab.filePath}
                    onExit={() => {
                      setActiveGroup(group.id);
                      closeTab(tabIndex);
                    }}
                  />
                  <TerminalMenu termId={tab.terminalSessionId!} cwd={tab.filePath} />
                </TermGraphSplit>
              );
            })}
        </ErrorBoundary>
        {/* Split-right overlay when dragging a tab over content */}
        {contentDragOver && (
          <div
            className="absolute inset-0 z-50 pointer-events-none flex items-center justify-center"
            style={{
              background: "color-mix(in srgb, var(--theme-accent) 8%, transparent)",
              borderRight: "2px solid var(--theme-accent)",
            }}
          >
            <span
              className="text-xs font-medium px-2 py-1 rounded"
              style={{
                color: "var(--theme-accent)",
                background: "color-mix(in srgb, var(--theme-accent) 15%, var(--theme-bg))",
              }}
            >
              Split Right
            </span>
          </div>
        )}
      </div>
      {/* Reserves the 8px gap the sliding active-group bar in EditorPanel sits centered in */}
      <div className="h-2 flex-shrink-0" />
    </div>
  );
}
