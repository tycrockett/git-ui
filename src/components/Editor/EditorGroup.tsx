import { useState } from "react";
import { useAtom } from "jotai";
import {
  setActiveGroupAtom,
  closeTabAtom,
  splitWithTabAtom,
  reloadExternalChangeAtom,
  dismissExternalChangeAtom,
  diffExternalChangeAtom,
} from "../../stores/editorStore";
import type { EditorGroup as EditorGroupData } from "../../stores/editorStore";
import { MonacoEditor } from "./MonacoEditor";
import { TerminalTab } from "./TerminalTab";
import { SettingsTab } from "./SettingsTab";
import { DebugTab } from "./DebugTab";
import { ImageTab } from "./ImageTab";
import { ChangesTab } from "./ChangesTab";
import { VisualizeTab } from "./VisualizeTab";
import { Breadcrumbs } from "./Breadcrumbs";
import { EditorTabBar } from "./EditorTabBar";
import { ArrowClockwise } from "@phosphor-icons/react";

interface EditorGroupProps {
  group: EditorGroupData;
  isActive: boolean;
  isSplit: boolean;
}

export function EditorGroup({ group, isActive, isSplit }: EditorGroupProps) {
  const [, setActiveGroup] = useAtom(setActiveGroupAtom);
  const [, closeTab] = useAtom(closeTabAtom);
  const [, splitWithTab] = useAtom(splitWithTabAtom);
  const [, reloadExternalChange] = useAtom(reloadExternalChangeAtom);
  const [, dismissExternalChange] = useAtom(dismissExternalChangeAtom);
  const [, diffExternalChange] = useAtom(diffExternalChangeAtom);
  const [contentDragOver, setContentDragOver] = useState(false);

  const activeTab =
    group.activeIndex >= 0 && group.activeIndex < group.tabs.length
      ? group.tabs[group.activeIndex]
      : null;

  return (
    <div
      className="flex flex-col h-full"
      style={{ background: "var(--theme-bg)" }}
      onMouseDown={() => {
        if (!isActive) setActiveGroup(group.id);
      }}
    >
      {/* When split, each pane carries its own tab bar; a single editor's bar
          lives in the app header instead. */}
      {isSplit && <EditorTabBar group={group} isActive={isActive} inHeader={false} />}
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
        tabIndex={-1}
        className="flex-1 overflow-hidden relative outline-none"
        onClick={(e) => {
          if (!isActive) setActiveGroup(group.id);
          // Monaco (EditContext mode) and xterm focus their own surface on click.
          // Re-grabbing focus here lands on Monaco's IME textarea instead of its
          // .native-edit-context surface, which blurs the editor and drops the caret.
          if ((e.target as HTMLElement).closest(".monaco-editor, .xterm")) return;
          const container = e.currentTarget;
          const target = container.querySelector<HTMLElement>(
            ".monaco-editor .native-edit-context, .monaco-editor textarea, .xterm textarea, textarea, input"
          );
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
        {activeTab?.mode === "settings" && <SettingsTab />}
        {activeTab?.mode === "debug" && <DebugTab />}
        {activeTab?.mode === "changes" && <ChangesTab />}
        {activeTab?.mode === "visualize" && <VisualizeTab />}
        {activeTab?.mode === "image" && <ImageTab tab={activeTab} />}
        {group.tabs
          .filter((tab) => tab.mode === "file" || tab.mode === "diff")
          .map((tab) => (
            <MonacoEditor
              key={tab.id}
              tab={tab}
              visible={activeTab?.id === tab.id}
            />
          ))}
        {group.tabs
          .filter((tab) => tab.mode === "terminal" && tab.terminalSessionId)
          .map((tab) => {
            const tabIndex = group.tabs.indexOf(tab);
            return (
              <TerminalTab
                key={tab.id}
                sessionId={tab.terminalSessionId!}
                visible={activeTab?.id === tab.id}
                cwd={tab.filePath}
                onExit={() => {
                  setActiveGroup(group.id);
                  closeTab(tabIndex);
                }}
              />
            );
          })}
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
    </div>
  );
}
