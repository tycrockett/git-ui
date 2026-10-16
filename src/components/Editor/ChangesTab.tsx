import { useEffect, useRef, useCallback, useMemo, useState } from "react";
import clsx from "clsx";
import { useAtom } from "jotai";
import { DiffEditor } from "@monaco-editor/react";
import { clearSelection, reportSelection, watchSelection } from "../../services/mcpSelection";
import { trimSlash } from "../../services/ontology/normalize";
import { settingsAtom } from "../../stores/directoryStore";
import { themeAtom } from "../../stores/themeStore";
import { openFileAtom } from "../../stores/editorStore";

import { registerTheme } from "../../services/monaco/monacoSetup";
import {
  changedFilesAtom,
  selectedFileIndexAtom,
  fileChangeDataAtom,
  changesLoadingAtom,
  loadChangedFilesAtom,
  refreshChangesAtom,
  selectFileAtom,
  stageFileAtom,
  unstageFileAtom,
  discardFileAtom,
  changesPanelWidthsAtom,
  loadChangesPanelWidthsAtom,
  saveChangesPanelWidthsAtom,
  changesCommitAtom,
  revertFileToBaseAtom,
  getMergeBase,
  parseRange,
  loadRecentCommits,
  pickCommitAtom,
  type ChangedFile,
  type FileChangeData,
} from "../../stores/changesStore";
import { useDirectoryWatch } from "../../common/useDirectoryWatch";
import { ChangesContextMenu, type ChangesMenuItem } from "./ChangesContextMenu";
import { Plus, Minus, X as XIcon } from "@phosphor-icons/react";
import {
  FileIcon,
  FileTsIcon,
  FileJsIcon,
  FileCssIcon,
  FileHtmlIcon,
  FileDocIcon,
  FileImageIcon,
  GearSixIcon,
  BracketsSquareIcon,
} from "@phosphor-icons/react";

function sanitizeDirectory(dir: string): string {
  return dir.replace(/[/\\:]/g, "_");
}

// --- File icon maps (mirroring TreeNode.tsx) ---

const EXT_ICON_MAP: Record<string, React.ElementType> = {
  ts: FileTsIcon,
  tsx: FileTsIcon,
  js: FileJsIcon,
  jsx: FileJsIcon,
  css: FileCssIcon,
  scss: FileCssIcon,
  less: FileCssIcon,
  html: FileHtmlIcon,
  htm: FileHtmlIcon,
  json: BracketsSquareIcon,
  md: FileDocIcon,
  mdx: FileDocIcon,
  txt: FileDocIcon,
  png: FileImageIcon,
  jpg: FileImageIcon,
  jpeg: FileImageIcon,
  gif: FileImageIcon,
  svg: FileImageIcon,
  ico: FileImageIcon,
  webp: FileImageIcon,
};

const CONFIG_FILES = new Set([
  "package.json",
  "tsconfig.json",
  "vite.config.ts",
  "vite.config.js",
  "vite.config.mjs",
  "tailwind.config.js",
  "tailwind.config.ts",
  "postcss.config.js",
  "postcss.config.mjs",
  "eslint.config.js",
  ".eslintrc",
  ".prettierrc",
  "webpack.config.js",
  "rollup.config.js",
  "babel.config.js",
  "jest.config.js",
  "forge.config.js",
]);

function getFileIcon(name: string): React.ElementType {
  if (CONFIG_FILES.has(name)) return GearSixIcon;
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return EXT_ICON_MAP[ext] || FileIcon;
}

// --- Resize handle hook ---

function useResizeHandle(
  defaultWidth: number,
  min: number,
  max: number,
  side: "left" | "right",
  onWidthChange?: (w: number) => void
) {
  const [width, setWidth] = useState(defaultWidth);
  const dragging = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      dragging.current = true;
      const container = containerRef.current?.parentElement;
      if (!container) return;

      const onMouseMove = (ev: MouseEvent) => {
        if (!dragging.current) return;
        const rect = container.getBoundingClientRect();
        let w: number;
        if (side === "left") {
          w = ev.clientX - rect.left;
        } else {
          w = rect.right - ev.clientX;
        }
        setWidth(Math.max(min, Math.min(w, max)));
      };

      const onMouseUp = () => {
        dragging.current = false;
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
        document.body.style.cursor = "";
        // Fire persistence callback on resize end
        onWidthChange?.(Math.max(min, Math.min(containerRef.current?.getBoundingClientRect().width || defaultWidth, max)));
      };

      document.body.style.cursor = "col-resize";
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [min, max, side, onWidthChange, defaultWidth]
  );

  return { width, setWidth, onMouseDown, containerRef };
}

// --- Status labels ---

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  M: { label: "M", color: "var(--theme-warning, #e5c07b)" },
  A: { label: "A", color: "var(--theme-success, #98c379)" },
  D: { label: "D", color: "var(--theme-error, #e06c75)" },
  R: { label: "R", color: "var(--theme-info, #61afef)" },
  "?": { label: "U", color: "var(--theme-success, #98c379)" },
  U: { label: "C", color: "var(--theme-error, #e06c75)" },
};

function getStatusInfo(file: ChangedFile): { label: string; color: string } {
  // Prefer staged status for display if staged, otherwise unstaged
  const code = file.isStaged ? file.stagedStatus : file.unstagedStatus;
  return STATUS_LABELS[code] || { label: code, color: "var(--theme-fg-faint)" };
}

// --- Main component ---

export function ChangesTab() {
  const [settings] = useAtom(settingsAtom);
  const [theme] = useAtom(themeAtom);
  const [changedFiles] = useAtom(changedFilesAtom);
  const [selectedIndex] = useAtom(selectedFileIndexAtom);
  const [fileData] = useAtom(fileChangeDataAtom);
  const [loading] = useAtom(changesLoadingAtom);
  const [, loadChangedFiles] = useAtom(loadChangedFilesAtom);
  const [, refreshChanges] = useAtom(refreshChangesAtom);
  const [, selectFile] = useAtom(selectFileAtom);
  const [, stageFile] = useAtom(stageFileAtom);
  const [, unstageFile] = useAtom(unstageFileAtom);
  const [, discardFile] = useAtom(discardFileAtom);
  const [panelWidths, setPanelWidths] = useAtom(changesPanelWidthsAtom);
  const [, loadPanelWidths] = useAtom(loadChangesPanelWidthsAtom);
  const [, savePanelWidths] = useAtom(saveChangesPanelWidthsAtom);
  const [commitHash] = useAtom(changesCommitAtom);
  const [, openFile] = useAtom(openFileAtom);
  const [, revertFileToBase] = useAtom(revertFileToBaseAtom);
  const isCommitMode = commitHash !== null;

  const selected = changedFiles[selectedIndex];
  const selectedPath =
    selected && settings.directory
      ? `${trimSlash(settings.directory)}/${selected.relativePath}`
      : undefined;

  // Which changed file is being read is what claude needs here; a line range only exists
  // once the user selects inside the diff.
  useEffect(() => {
    if (selectedPath) reportSelection(selectedPath);
  }, [selectedPath]);

  // Leaving the tab leaves a changed file sitting in the CLI's footer otherwise.
  useEffect(() => () => clearSelection(), []);

  const handleOpen = useCallback(
    (index: number) => {
      const file = changedFiles[index];
      if (!file || !settings.directory) return;
      // openFileAtom reads the file, so a deleted path would just throw.
      if (file.stagedStatus === "D" || file.unstagedStatus === "D") return;
      openFile(`${trimSlash(settings.directory)}/${file.relativePath}`);
    },
    [changedFiles, settings.directory, openFile]
  );

  const handleRevertToBase = useCallback(
    (index: number, base: string) => {
      revertFileToBase({ index, base });
    },
    [revertFileToBase]
  );

  const fileList = useResizeHandle(panelWidths.fileList, 120, 400, "left", (w) => {
    setPanelWidths((prev) => ({ ...prev, fileList: w }));
    savePanelWidths();
  });

  const handleNotesHeightChange = useCallback((h: number) => {
    setPanelWidths((prev) => ({ ...prev, notesHeight: h }));
    savePanelWidths();
  }, [setPanelWidths, savePanelWidths]);

  // Load persisted widths on mount
  useEffect(() => {
    loadPanelWidths().then(() => {
      // Sync local state after loading
    });
  }, []);

  // Sync resize handle widths when panelWidths atom changes
  useEffect(() => {
    fileList.setWidth(panelWidths.fileList);
  }, [panelWidths.fileList]);

  // Load/reload when directory or commit mode changes
  useEffect(() => {
    loadChangedFiles();
  }, [settings.directory, commitHash]);

  // Auto-refresh on file system changes (only in working tree mode)
  useDirectoryWatch(isCommitMode ? null : settings.directory, loadChangedFiles, 500);

  return (
    <div className="flex h-full" style={{ background: "var(--theme-bg)" }}>
      <FileListPanel
        files={changedFiles}
        selectedIndex={selectedIndex}
        loading={loading}
        onSelect={selectFile}
        onRefresh={refreshChanges}
        onStage={stageFile}
        onUnstage={unstageFile}
        onDiscard={discardFile}
        width={fileList.width}
        containerRef={fileList.containerRef}
        commitHash={commitHash}
        directory={settings.directory}
        notesHeight={panelWidths.notesHeight}
        onNotesHeightChange={handleNotesHeightChange}
        onOpen={handleOpen}
        onRevertToBase={handleRevertToBase}
      />
      {/* Resize handle: file list */}
      <div
        className="w-1 flex-shrink-0 cursor-col-resize hover:bg-[var(--theme-accent)] transition-colors"
        style={{ background: "var(--theme-border)" }}
        onMouseDown={fileList.onMouseDown}
      />
      {fileData ? (
        <DiffEditorPanel
          fileData={fileData}
          filePath={selectedPath}
          theme={theme}
          settings={settings}
        />
      ) : (
        <div
          className="flex-1 flex items-center justify-center"
          style={{ color: "var(--theme-fg-faint)" }}
        >
          <span className="text-sm">
            {loading ? "Loading..." : changedFiles.length === 0 ? "No changes" : "Select a file"}
          </span>
        </div>
      )}
    </div>
  );
}

// --- File list panel with staged/unstaged sections ---

function FileListPanel({
  files,
  selectedIndex,
  loading,
  onSelect,
  onRefresh,
  onStage,
  onUnstage,
  onDiscard,
  width,
  containerRef,
  commitHash,
  directory,
  notesHeight,
  onNotesHeightChange,
  onOpen,
  onRevertToBase,
}: {
  files: ChangedFile[];
  selectedIndex: number;
  loading: boolean;
  onSelect: (i: number) => void;
  onRefresh: () => void;
  onStage: (i: number) => void;
  onUnstage: (i: number) => void;
  onDiscard: (i: number) => void;
  width: number;
  containerRef: React.RefObject<HTMLDivElement | null>;
  commitHash: string | null;
  directory: string;
  notesHeight: number;
  onNotesHeightChange: (h: number) => void;
  onOpen: (i: number) => void;
  onRevertToBase: (i: number, base: string) => void;
}) {
  const isCommitMode = commitHash !== null;
  const range = commitHash ? parseRange(commitHash) : null;
  const title = !commitHash
    ? "Changes"
    : range
      ? `Branch ${range.base.slice(0, 7)}..${range.target.slice(0, 7)}`
      : `Commit ${commitHash.slice(0, 7)}`;
  const listRef = useRef<HTMLDivElement>(null);
  const [confirmDiscardIndex, setConfirmDiscardIndex] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; index: number } | null>(null);
  const [baseRef, setBaseRef] = useState<string | null>(null);
  const [commitMenu, setCommitMenu] = useState<{ x: number; y: number; items: ChangesMenuItem[] } | null>(null);
  const [, pickCommit] = useAtom(pickCommitAtom);

  const openCommitMenu = useCallback(
    async (e: React.MouseEvent) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const commits = directory ? await loadRecentCommits(directory) : [];
      setCommitMenu({
        x: rect.left,
        y: rect.bottom + 2,
        items: [
          { label: "Working tree / branch", action: () => pickCommit(null) },
          ...commits.map((c) => ({
            label: `${c.hash.slice(0, 7)} ${c.subject}`,
            action: () => pickCommit(c.hash),
          })),
        ],
      });
    },
    [directory, pickCommit]
  );
  const [localNotesHeight, setLocalNotesHeight] = useState(notesHeight);
  const notesHeightRef = useRef(notesHeight);

  // Sync if prop changes (e.g. loaded from persistence)
  useEffect(() => {
    setLocalNotesHeight(notesHeight);
    notesHeightRef.current = notesHeight;
  }, [notesHeight]);

  const handleNotesDragStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const container = containerRef.current;
      if (!container) return;

      const onMouseMove = (ev: MouseEvent) => {
        const rect = container.getBoundingClientRect();
        const h = rect.bottom - ev.clientY;
        const clamped = Math.max(60, Math.min(h, rect.height - 80));
        notesHeightRef.current = clamped;
        setLocalNotesHeight(clamped);
      };

      const onMouseUp = () => {
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
        document.body.style.cursor = "";
        onNotesHeightChange(notesHeightRef.current);
      };

      document.body.style.cursor = "row-resize";
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [containerRef, onNotesHeightChange]
  );

  // Range mode already carries the base; working tree mode has to resolve it. Single
  // commit mode has no branch base, so the revert item stays hidden there.
  useEffect(() => {
    const range = commitHash ? parseRange(commitHash) : null;
    if (range) {
      setBaseRef(range.base);
      return;
    }
    if (commitHash || !directory) {
      setBaseRef(null);
      return;
    }
    let cancelled = false;
    getMergeBase(directory).then((base) => {
      if (!cancelled) setBaseRef(base);
    });
    return () => {
      cancelled = true;
    };
  }, [directory, commitHash]);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, index: number) => {
      e.preventDefault();
      e.stopPropagation();
      onSelect(index);
      setMenu({ x: e.clientX, y: e.clientY, index });
    },
    [onSelect]
  );

  const menuItems = useMemo<ChangesMenuItem[]>(() => {
    if (!menu) return [];
    const file = files[menu.index];
    if (!file) return [];
    const index = menu.index;
    const isDeleted = file.stagedStatus === "D" || file.unstagedStatus === "D";
    const items: ChangesMenuItem[] = [];
    if (!isDeleted) items.push({ label: "Open in Editor", action: () => onOpen(index) });
    if (!isCommitMode && file.isUnstaged) {
      items.push({ label: "Stage", action: () => onStage(index) });
    }
    if (!isCommitMode && file.isStaged) {
      items.push({ label: "Unstage", action: () => onUnstage(index) });
    }
    if (!isCommitMode && file.isUnstaged) {
      items.push({
        label: "Discard Changes",
        action: () => onDiscard(index),
        confirm: "Click again to discard",
      });
    }
    items.push({
      label: "Copy Path",
      action: () => navigator.clipboard.writeText(file.relativePath),
    });
    if (baseRef) {
      items.push({
        label: "Remove From Branch",
        action: () => onRevertToBase(index, baseRef),
        confirm: "Click again to remove",
      });
    }
    return items;
  }, [menu, files, isCommitMode, baseRef, onOpen, onStage, onUnstage, onDiscard, onRevertToBase]);

  // Derive staged/unstaged entries preserving global indices
  const stagedEntries: { file: ChangedFile; globalIndex: number }[] = [];
  const unstagedEntries: { file: ChangedFile; globalIndex: number }[] = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (file.isStaged) stagedEntries.push({ file, globalIndex: i });
    if (file.isUnstaged) unstagedEntries.push({ file, globalIndex: i });
  }

  // Build flat ordered list for keyboard navigation
  const flatOrder: number[] = [];
  for (const e of stagedEntries) flatOrder.push(e.globalIndex);
  for (const e of unstagedEntries) flatOrder.push(e.globalIndex);

  // Keyboard navigation
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (files.length === 0) return;
      const currentFlatIdx = flatOrder.indexOf(selectedIndex);

      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        const nextFlatIdx = currentFlatIdx < flatOrder.length - 1 ? currentFlatIdx + 1 : 0;
        onSelect(flatOrder[nextFlatIdx]);
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        const prevFlatIdx = currentFlatIdx > 0 ? currentFlatIdx - 1 : flatOrder.length - 1;
        onSelect(flatOrder[prevFlatIdx]);
      } else if (e.key === "Enter") {
        e.preventDefault();
        onSelect(selectedIndex);
      }
    },
    [files.length, selectedIndex, onSelect, flatOrder]
  );

  // Auto scroll selected into view
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-file-index="${selectedIndex}"]`);
    if (el) {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [selectedIndex]);

  const handleDiscard = useCallback(
    (globalIndex: number) => {
      if (confirmDiscardIndex === globalIndex) {
        onDiscard(globalIndex);
        setConfirmDiscardIndex(null);
      } else {
        setConfirmDiscardIndex(globalIndex);
      }
    },
    [confirmDiscardIndex, onDiscard]
  );

  // Dismiss confirm on click outside
  useEffect(() => {
    if (confirmDiscardIndex === null) return;
    const handler = () => setConfirmDiscardIndex(null);
    const t = setTimeout(() => document.addEventListener("click", handler, { once: true }), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener("click", handler);
    };
  }, [confirmDiscardIndex]);

  return (
    <div
      ref={containerRef}
      data-hint-group="changes"
      className="flex flex-col flex-shrink-0 overflow-hidden"
      style={{ width, background: "var(--theme-bg)" }}
    >
      <div
        className="flex items-center justify-between px-3 py-1.5 text-xs font-medium flex-shrink-0"
        style={{
          color: "var(--theme-fg-muted)",
          borderBottom: "1px solid var(--theme-border)",
        }}
      >
        <button
          onClick={openCommitMenu}
          className="cursor-pointer hover:opacity-80 truncate"
          title="Pick a commit"
        >
          {title} ({files.length}) \u25BE
        </button>
        <button
          onClick={onRefresh}
          className="cursor-pointer hover:opacity-80 text-xs px-1"
          style={{ color: "var(--theme-fg-faint)" }}
          title="Refresh"
        >
          {loading ? "..." : "\u21BB"}
        </button>
      </div>
      <div
        ref={listRef}
        className="flex-1 overflow-y-auto outline-none min-h-0"
        tabIndex={0}
        onKeyDown={handleKeyDown}
      >
        {isCommitMode ? (
          /* Commit mode: flat file list, no staging actions */
          files.map((file, i) => (
            <FileRow
              key={file.relativePath}
              file={file}
              globalIndex={i}
              isSelected={i === selectedIndex}
              onSelect={onSelect}
              onOpen={onOpen}
              onContextMenu={handleContextMenu}
              actions={null}
            />
          ))
        ) : (
          <>
            {/* Staged section */}
            {stagedEntries.length > 0 && (
              <>
                <div
                  className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--theme-fg-faint)", background: "var(--theme-bg)" }}
                >
                  Staged Changes ({stagedEntries.length})
                </div>
                {stagedEntries.map(({ file, globalIndex }) => (
                  <FileRow
                    key={`staged-${file.relativePath}`}
                    file={file}
                    globalIndex={globalIndex}
                    isSelected={globalIndex === selectedIndex}
                    onSelect={onSelect}
                    onOpen={onOpen}
                    onContextMenu={handleContextMenu}
                    enter="up"
                    actions={
                      <button
                        onClick={(e) => { e.stopPropagation(); onUnstage(globalIndex); }}
                        className="flex items-center justify-center w-4 h-4 rounded cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                        style={{ color: "var(--theme-error, #e06c75)" }}
                        title="Unstage"
                      >
                        <Minus size={12} weight="bold" />
                      </button>
                    }
                  />
                ))}
              </>
            )}

            {/* Unstaged section */}
            {unstagedEntries.length > 0 && (
              <>
                <div
                  className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--theme-fg-faint)", background: "var(--theme-bg)" }}
                >
                  Changes ({unstagedEntries.length})
                </div>
                {unstagedEntries.map(({ file, globalIndex }) => (
                  <FileRow
                    key={`unstaged-${file.relativePath}`}
                    file={file}
                    globalIndex={globalIndex}
                    isSelected={globalIndex === selectedIndex}
                    onSelect={onSelect}
                    onOpen={onOpen}
                    onContextMenu={handleContextMenu}
                    enter="down"
                    actions={
                      <div className="flex items-center gap-0.5">
                        <button
                          onClick={(e) => { e.stopPropagation(); onStage(globalIndex); }}
                          className="flex items-center justify-center w-4 h-4 rounded cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                          style={{ color: "var(--theme-success, #98c379)" }}
                          title="Stage"
                        >
                          <Plus size={12} weight="bold" />
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDiscard(globalIndex); }}
                          className="flex items-center justify-center w-4 h-4 rounded cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                          style={{
                            color: confirmDiscardIndex === globalIndex
                              ? "var(--theme-error, #e06c75)"
                              : "var(--theme-fg-faint)",
                          }}
                          title={confirmDiscardIndex === globalIndex ? "Click again to confirm discard" : "Discard changes"}
                        >
                          <XIcon size={12} weight="bold" />
                        </button>
                      </div>
                    }
                    confirmDiscard={confirmDiscardIndex === globalIndex}
                  />
                ))}
              </>
            )}
          </>
        )}
      </div>
      {/* Notes resize handle */}
      <div
        className="h-1 flex-shrink-0 cursor-row-resize hover:bg-[var(--theme-accent)] transition-colors"
        style={{ background: "var(--theme-border)" }}
        onMouseDown={handleNotesDragStart}
      />
      {/* Notes panel */}
      <NotesPanel
        directory={directory}
        height={localNotesHeight}
      />
      {menu && menuItems.length > 0 && (
        <ChangesContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems}
          onClose={() => setMenu(null)}
        />
      )}
      {commitMenu && (
        <ChangesContextMenu
          x={commitMenu.x}
          y={commitMenu.y}
          items={commitMenu.items}
          onClose={() => setCommitMenu(null)}
        />
      )}
    </div>
  );
}

// --- Individual file row ---

function FileRow({
  file,
  globalIndex,
  isSelected,
  onSelect,
  onOpen,
  onContextMenu,
  actions,
  confirmDiscard,
  enter,
}: {
  file: ChangedFile;
  globalIndex: number;
  isSelected: boolean;
  onSelect: (i: number) => void;
  onOpen?: (i: number) => void;
  onContextMenu?: (e: React.MouseEvent, i: number) => void;
  actions: React.ReactNode | null;
  // Staging remounts the row under a new section key; enter from the side it
  // travelled from so the move reads as one motion instead of a swap.
  enter?: "up" | "down";
  confirmDiscard?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const name = file.relativePath.split("/").pop() || file.relativePath;
  const statusInfo = getStatusInfo(file);
  const IconComponent = getFileIcon(name);

  return (
    <div
      data-file-index={globalIndex}
      onClick={() => onSelect(globalIndex)}
      onDoubleClick={() => onOpen?.(globalIndex)}
      onContextMenu={(e) => onContextMenu?.(e, globalIndex)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={clsx(
        "flex items-center gap-1.5 px-3 py-1 cursor-pointer text-xs relative",
        enter === "up" && "animate-rise-in",
        enter === "down" && "animate-drop-in",
      )}
      style={{
        background: isSelected ? "var(--theme-bg)" : "transparent",
        color: isSelected ? "var(--theme-fg)" : "var(--theme-fg-muted)",
        borderLeft: isSelected ? "2px solid var(--theme-accent)" : "2px solid transparent",
      }}
      title={file.relativePath}
    >
      <span
        className="flex-shrink-0 font-mono font-bold text-[10px] w-3 text-center"
        style={{ color: statusInfo.color }}
      >
        {statusInfo.label}
      </span>
      <IconComponent
        size={14}
        style={{ color: "var(--theme-fg-faint)" }}
        className="flex-shrink-0"
      />
      <span className="flex-shrink-0 truncate">{name}</span>
      {(file.additions !== undefined || file.deletions !== undefined) && (
        <span className="flex-shrink-0 text-[10px] ml-auto font-mono flex gap-1">
          {file.additions !== undefined && file.additions > 0 && (
            <span style={{ color: "var(--theme-success, #98c379)" }}>+{file.additions}</span>
          )}
          {file.deletions !== undefined && file.deletions > 0 && (
            <span style={{ color: "var(--theme-error, #e06c75)" }}>-{file.deletions}</span>
          )}
        </span>
      )}
      {/* Action buttons on hover */}
      {actions && (hovered || confirmDiscard) && (
        <div
          className="absolute right-1 top-0 bottom-0 flex items-center"
          style={{ background: "var(--theme-bg)" }}
        >
          {confirmDiscard && (
            <span className="text-[9px] mr-1" style={{ color: "var(--theme-error, #e06c75)" }}>
              confirm?
            </span>
          )}
          {actions}
        </div>
      )}
    </div>
  );
}

// --- Notes panel ---

function NotesPanel({ directory, height }: { directory: string; height: number }) {
  const [content, setContent] = useState("");
  const [notesPath, setNotesPath] = useState<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!directory) return;
    let cancelled = false;

    async function load() {
      const notesDir = await window.store.path("notes");
      await window.file.mkdir(notesDir);
      const filename = sanitizeDirectory(directory) + ".md";
      const path = `${notesDir}/${filename}`;
      if (cancelled) return;
      setNotesPath(path);

      const stat = await window.file.stat(path);
      if (cancelled) return;
      if (stat.exists) {
        const text = await window.file.read(path);
        if (!cancelled) setContent(text);
      } else {
        const dirName = directory.split("/").pop() || directory;
        if (!cancelled) setContent(`# ${dirName}\n\n`);
      }
    }

    load();
    return () => { cancelled = true; };
  }, [directory]);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const text = e.target.value;
      setContent(text);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (notesPath) {
        saveTimerRef.current = setTimeout(() => {
          window.file.write(notesPath, text);
        }, 500);
      }
    },
    [notesPath]
  );

  return (
    <div
      className="flex flex-col flex-shrink-0"
      style={{ height, background: "var(--theme-bg)" }}
    >
      <div
        className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider flex-shrink-0"
        style={{
          color: "var(--theme-fg-faint)",
          borderBottom: "1px solid var(--theme-border)",
        }}
      >
        Notes
      </div>
      <textarea
        value={content}
        onChange={handleChange}
        className="flex-1 resize-none text-xs p-2 outline-none min-h-0 font-mono"
        style={{
          background: "var(--theme-bg)",
          color: "var(--theme-fg)",
          lineHeight: "1.5",
        }}
        spellCheck={false}
      />
    </div>
  );
}

// --- Diff editor panel using Monaco's built-in DiffEditor ---

function DiffEditorPanel({
  fileData,
  filePath,
  theme,
  settings,
}: {
  fileData: FileChangeData;
  filePath?: string;
  theme: string;
  settings: any;
}) {
  const pathRef = useRef(filePath);
  pathRef.current = filePath;

  const original = fileData.displayMode === "head"
    ? fileData.headContent
    : fileData.headContent;
  const modified = fileData.displayMode === "head"
    ? ""
    : fileData.currentContent;

  return (
    <div className="flex-1 min-w-0 overflow-hidden">
      <DiffEditor
        key={fileData.language + ":" + fileData.displayMode + ":" + original.slice(0, 30) + ":" + modified.slice(0, 30)}
        original={original}
        modified={modified}
        language={fileData.language}
        theme={theme}
        onMount={(diffEditor, monaco) => {
          registerTheme(monaco);
          // Modified side only: the original side numbers HEAD's lines, and reporting
          // those under the working-tree path would point claude at the wrong code.
          watchSelection(diffEditor.getModifiedEditor(), () => pathRef.current);
        }}
        options={{
          readOnly: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          renderLineHighlight: "none",
          overviewRulerBorder: false,
          fontSize: settings.fontSize || 13,
          fontFamily: settings.fontFamily || undefined,
          lineHeight: settings.lineHeight || 18,
          renderSideBySide: true,
          enableSplitViewResizing: true,
          ignoreTrimWhitespace: false,
        }}
      />
    </div>
  );
}
