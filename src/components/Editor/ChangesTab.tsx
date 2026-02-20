import { useEffect, useRef, useCallback, useState, useMemo } from "react";
import { useAtom } from "jotai";
import Editor, { type Monaco } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import { settingsAtom } from "../../stores/directoryStore";
import { themeAtom } from "../../stores/themeStore";
import { registerTheme } from "../../services/monaco/monacoSetup";
import {
  changedFilesAtom,
  selectedFileIndexAtom,
  fileChangeDataAtom,
  changesLoadingAtom,
  loadChangedFilesAtom,
  selectFileAtom,
  stageFileAtom,
  unstageFileAtom,
  discardFileAtom,
  changesPanelWidthsAtom,
  loadChangesPanelWidthsAtom,
  saveChangesPanelWidthsAtom,
  changesCommitAtom,
  type ChangedFile,
  type FileChangeData,
} from "../../stores/changesStore";
import type { ChangeHunk } from "../../utils/changeHunks";
import { useDirectoryWatch } from "../../common/useDirectoryWatch";
import { ArrowDown, ArrowUp, Plus, Minus, X as XIcon } from "@phosphor-icons/react";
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
        document.body.style.userSelect = "";
        // Fire persistence callback on resize end
        onWidthChange?.(Math.max(min, Math.min(containerRef.current?.getBoundingClientRect().width || defaultWidth, max)));
      };

      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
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
  const [, selectFile] = useAtom(selectFileAtom);
  const [, stageFile] = useAtom(stageFileAtom);
  const [, unstageFile] = useAtom(unstageFileAtom);
  const [, discardFile] = useAtom(discardFileAtom);
  const [panelWidths, setPanelWidths] = useAtom(changesPanelWidthsAtom);
  const [, loadPanelWidths] = useAtom(loadChangesPanelWidthsAtom);
  const [, savePanelWidths] = useAtom(saveChangesPanelWidthsAtom);
  const [commitHash] = useAtom(changesCommitAtom);
  const isCommitMode = commitHash !== null;

  const fileList = useResizeHandle(panelWidths.fileList, 120, 400, "left", (w) => {
    setPanelWidths((prev) => ({ ...prev, fileList: w }));
    savePanelWidths();
  });
  const bubbles = useResizeHandle(panelWidths.bubbles, 160, Infinity, "right", (w) => {
    setPanelWidths((prev) => ({ ...prev, bubbles: w }));
    savePanelWidths();
  });

  // Load persisted widths on mount
  useEffect(() => {
    loadPanelWidths().then(() => {
      // Sync local state after loading
    });
  }, []);

  // Sync resize handle widths when panelWidths atom changes
  useEffect(() => {
    fileList.setWidth(panelWidths.fileList);
    bubbles.setWidth(panelWidths.bubbles);
  }, [panelWidths.fileList, panelWidths.bubbles]);

  // Initial load
  useEffect(() => {
    loadChangedFiles();
  }, [settings.directory]);

  // Auto-refresh on file system changes (only in working tree mode)
  useDirectoryWatch(isCommitMode ? null : settings.directory, loadChangedFiles, 500);

  return (
    <div className="flex h-full" style={{ background: "var(--theme-bg)" }}>
      <FileListPanel
        files={changedFiles}
        selectedIndex={selectedIndex}
        loading={loading}
        onSelect={selectFile}
        onRefresh={loadChangedFiles}
        onStage={stageFile}
        onUnstage={unstageFile}
        onDiscard={discardFile}
        width={fileList.width}
        containerRef={fileList.containerRef}
        commitHash={commitHash}
      />
      {/* Resize handle: file list */}
      <div
        className="w-1 flex-shrink-0 cursor-col-resize hover:bg-[var(--theme-accent)] transition-colors"
        style={{ background: "var(--theme-border)" }}
        onMouseDown={fileList.onMouseDown}
      />
      {fileData ? (
        <EditorWithBubbles
          fileData={fileData}
          theme={theme}
          settings={settings}
          bubblesWidth={bubbles.width}
          bubblesContainerRef={bubbles.containerRef}
          onBubblesResize={bubbles.onMouseDown}
          commitHash={commitHash}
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
}) {
  const isCommitMode = commitHash !== null;
  const listRef = useRef<HTMLDivElement>(null);
  const [confirmDiscardIndex, setConfirmDiscardIndex] = useState<number | null>(null);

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
      className="flex flex-col flex-shrink-0 overflow-hidden"
      style={{ width, background: "var(--theme-bg-lighter)" }}
    >
      <div
        className="flex items-center justify-between px-3 py-1.5 text-xs font-medium flex-shrink-0"
        style={{
          color: "var(--theme-fg-muted)",
          borderBottom: "1px solid var(--theme-border)",
        }}
      >
        <span>{isCommitMode ? `Commit ${commitHash!.slice(0, 7)}` : "Changes"} ({files.length})</span>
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
        className="flex-1 overflow-y-auto outline-none"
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
                  style={{ color: "var(--theme-fg-faint)", background: "var(--theme-bg-lighter)" }}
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
                  style={{ color: "var(--theme-fg-faint)", background: "var(--theme-bg-lighter)" }}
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
    </div>
  );
}

// --- Individual file row ---

function FileRow({
  file,
  globalIndex,
  isSelected,
  onSelect,
  actions,
  confirmDiscard,
}: {
  file: ChangedFile;
  globalIndex: number;
  isSelected: boolean;
  onSelect: (i: number) => void;
  actions: React.ReactNode | null;
  confirmDiscard?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const name = file.relativePath.split("/").pop() || file.relativePath;
  const dir = file.relativePath.includes("/")
    ? file.relativePath.slice(0, file.relativePath.lastIndexOf("/"))
    : "";
  const statusInfo = getStatusInfo(file);
  const IconComponent = getFileIcon(name);

  return (
    <div
      data-file-index={globalIndex}
      onClick={() => onSelect(globalIndex)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="flex items-center gap-1.5 px-3 py-1 cursor-pointer text-xs relative"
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
      <span className="truncate">{name}</span>
      {dir && (
        <span
          className="truncate text-[10px] ml-auto flex-shrink-0"
          style={{ color: "var(--theme-fg-faint)" }}
        >
          {dir}
        </span>
      )}
      {/* Action buttons on hover */}
      {actions && (hovered || confirmDiscard) && (
        <div
          className="absolute right-1 top-0 bottom-0 flex items-center"
          style={{ background: isSelected ? "var(--theme-bg)" : "var(--theme-bg-lighter)" }}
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

// --- Editor with context panel ---
// Editor shows CURRENT content with change decorations.
// Right panel shows full HEAD content, scroll-synced so the mapped old line aligns
// vertically with the clicked line in the editor.
// Exception: deleted files (displayMode "head") show HEAD with all-red decorations, no panel.

/** Map a new-file line number to the approximate old-file line number using hunk offsets. */
function mapNewLineToOld(targetNewLine: number, hunks: ChangeHunk[], oldLineCount: number): number {
  let offset = 0; // cumulative: newLine - oldLine
  for (const hunk of hunks) {
    if (targetNewLine < hunk.startLineInNew) break;

    if (hunk.type === "added") {
      if (targetNewLine <= hunk.endLineInNew) return hunk.startLineInOld;
      offset += hunk.newLines.length;
    } else if (hunk.type === "deleted") {
      offset -= hunk.oldLines.length;
    } else {
      // modified
      if (targetNewLine <= hunk.endLineInNew) {
        const posInHunk = targetNewLine - hunk.startLineInNew;
        const mapped = hunk.startLineInOld + Math.min(posInHunk, hunk.oldLines.length - 1);
        return Math.max(1, Math.min(mapped, oldLineCount));
      }
      offset += hunk.newLines.length - hunk.oldLines.length;
    }
  }
  return Math.max(1, Math.min(targetNewLine - offset, oldLineCount));
}

function EditorWithBubbles({
  fileData,
  theme,
  settings,
  bubblesWidth,
  bubblesContainerRef,
  onBubblesResize,
  commitHash,
}: {
  fileData: FileChangeData;
  theme: string;
  settings: any;
  bubblesWidth: number;
  bubblesContainerRef: React.RefObject<HTMLDivElement | null>;
  onBubblesResize: (e: React.MouseEvent) => void;
  commitHash: string | null;
}) {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const decorationIdsRef = useRef<string[]>([]);
  const contextScrollRef = useRef<HTMLDivElement>(null);
  const [hunkIndex, setHunkIndex] = useState(0);
  const [selectedLine, setSelectedLine] = useState<number | null>(null);
  const [selectedLineTopPx, setSelectedLineTopPx] = useState(0);
  const [contextLineHtmls, setContextLineHtmls] = useState<string[]>([]);

  const isCurrentMode = fileData.displayMode === "current";
  const hasHeadContent = isCurrentMode && fileData.headContent.length > 0;

  const oldFileLines = useMemo(
    () => fileData.headContent.split("\n"),
    [fileData.headContent]
  );

  // Set of old-file line numbers that belong to a hunk (deleted or modified)
  const changedOldLineSet = useMemo(() => {
    const set = new Set<number>();
    for (const hunk of fileData.hunks) {
      if (hunk.oldLines.length > 0) {
        for (let l = hunk.startLineInOld; l <= hunk.endLineInOld; l++) {
          set.add(l);
        }
      }
    }
    return set;
  }, [fileData.hunks]);

  // Compute the mapped old-file line for the selected line
  const mappedLine = useMemo(() => {
    if (selectedLine === null || !hasHeadContent) return null;
    return mapNewLineToOld(selectedLine, fileData.hunks, oldFileLines.length);
  }, [selectedLine, hasHeadContent, fileData.hunks, oldFileLines.length]);

  // Reset state on file change
  useEffect(() => {
    setHunkIndex(0);
    setSelectedLine(null);
    setContextLineHtmls([]);
  }, [fileData]);

  const editorDefaultValue = isCurrentMode
    ? fileData.currentContent
    : fileData.headContent;

  const hunkAnchorLine = useCallback(
    (hunk: ChangeHunk) => isCurrentMode ? hunk.startLineInNew : hunk.startLineInOld,
    [isCurrentMode]
  );

  const applyDecorations = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return;

    const decorations: editor.IModelDeltaDecoration[] = [];

    if (isCurrentMode) {
      const hasHead = fileData.headContent.length > 0;

      if (!hasHead) {
        const lineCount = ed.getModel()?.getLineCount() || 0;
        if (lineCount > 0) {
          decorations.push({
            range: { startLineNumber: 1, startColumn: 1, endLineNumber: lineCount, endColumn: 1 },
            options: {
              isWholeLine: true,
              linesDecorationsClassName: "git-gutter-added",
              className: "changes-line-added",
            },
          });
        }
      } else {
        for (const hunk of fileData.hunks) {
          if (hunk.type === "added") {
            decorations.push({
              range: {
                startLineNumber: hunk.startLineInNew, startColumn: 1,
                endLineNumber: hunk.endLineInNew, endColumn: 1,
              },
              options: {
                isWholeLine: true,
                linesDecorationsClassName: "git-gutter-added",
                className: "changes-line-added",
              },
            });
          } else if (hunk.type === "modified") {
            decorations.push({
              range: {
                startLineNumber: hunk.startLineInNew, startColumn: 1,
                endLineNumber: hunk.endLineInNew, endColumn: 1,
              },
              options: {
                isWholeLine: true,
                linesDecorationsClassName: "git-gutter-modified",
                className: "changes-line-modified",
              },
            });
          } else if (hunk.type === "deleted") {
            decorations.push({
              range: {
                startLineNumber: hunk.startLineInNew, startColumn: 1,
                endLineNumber: hunk.startLineInNew, endColumn: 1,
              },
              options: {
                isWholeLine: false,
                linesDecorationsClassName: "git-gutter-deleted",
              },
            });
          }
        }
      }
    } else {
      const lineCount = ed.getModel()?.getLineCount() || 0;
      if (lineCount > 0) {
        decorations.push({
          range: { startLineNumber: 1, startColumn: 1, endLineNumber: lineCount, endColumn: 1 },
          options: {
            isWholeLine: true,
            linesDecorationsClassName: "git-gutter-deleted-line",
            className: "changes-line-deleted",
          },
        });
      }
    }

    decorationIdsRef.current = ed.deltaDecorations(decorationIdsRef.current, decorations);
  }, [fileData, isCurrentMode]);

  // Colorize the entire old file for syntax highlighting in the right panel
  useEffect(() => {
    const m = monacoRef.current;
    if (!m || !hasHeadContent) {
      setContextLineHtmls([]);
      return;
    }

    m.editor
      .colorize(fileData.headContent, fileData.language, {})
      .then((html: string) => {
        const inner = html.replace(/^<div[^>]*>/, "").replace(/<\/div>$/, "");
        setContextLineHtmls(inner.split(/<br\s*\/?>/));
      })
      .catch(() => setContextLineHtmls([]));
  }, [fileData.headContent, fileData.language, hasHeadContent]);

  // Scroll the right panel so the mapped old line aligns with the editor cursor
  useEffect(() => {
    if (mappedLine === null || !contextScrollRef.current) return;
    const lineHeight = settings.lineHeight || 18;
    const mappedLinePx = (mappedLine - 1) * lineHeight;
    contextScrollRef.current.scrollTop = mappedLinePx - selectedLineTopPx;
  }, [mappedLine, selectedLineTopPx, settings.lineHeight]);

  // Hunk navigation
  const hunkCount = fileData.hunks.length;

  const scrollToNextHunk = useCallback(() => {
    const ed = editorRef.current;
    if (!ed || hunkCount === 0) return;

    const scrollTop = ed.getScrollTop();
    const threshold = scrollTop + 20;
    for (let i = 0; i < fileData.hunks.length; i++) {
      const line = hunkAnchorLine(fileData.hunks[i]);
      const top = ed.getTopForLineNumber(line);
      if (top > threshold) {
        setHunkIndex(i);
        ed.setPosition({ lineNumber: line, column: 1 });
        ed.revealLineInCenter(line);
        return;
      }
    }
    const line = hunkAnchorLine(fileData.hunks[0]);
    setHunkIndex(0);
    ed.setPosition({ lineNumber: line, column: 1 });
    ed.revealLineInCenter(line);
  }, [fileData.hunks, hunkCount, hunkAnchorLine]);

  const scrollToPrevHunk = useCallback(() => {
    const ed = editorRef.current;
    if (!ed || hunkCount === 0) return;

    const scrollTop = ed.getScrollTop();
    const threshold = scrollTop - 20;
    for (let i = fileData.hunks.length - 1; i >= 0; i--) {
      const line = hunkAnchorLine(fileData.hunks[i]);
      const top = ed.getTopForLineNumber(line);
      if (top < threshold) {
        setHunkIndex(i);
        ed.setPosition({ lineNumber: line, column: 1 });
        ed.revealLineInCenter(line);
        return;
      }
    }
    const lastIdx = fileData.hunks.length - 1;
    const line = hunkAnchorLine(fileData.hunks[lastIdx]);
    setHunkIndex(lastIdx);
    ed.setPosition({ lineNumber: line, column: 1 });
    ed.revealLineInCenter(line);
  }, [fileData.hunks, hunkCount, hunkAnchorLine]);

  const handleEditorMount = useCallback(
    (ed: editor.IStandaloneCodeEditor, monaco: Monaco) => {
      editorRef.current = ed;
      monacoRef.current = monaco;
      decorationIdsRef.current = [];
      registerTheme(monaco);

      requestAnimationFrame(() => applyDecorations());

      // Update context panel on cursor movement / click
      ed.onDidChangeCursorPosition((e) => {
        setSelectedLine(e.position.lineNumber);
        const top = ed.getTopForLineNumber(e.position.lineNumber) - ed.getScrollTop();
        setSelectedLineTopPx(top);
      });

      // Keep alignment in sync when editor scrolls
      ed.onDidScrollChange(() => {
        const pos = ed.getPosition();
        if (pos) {
          const top = ed.getTopForLineNumber(pos.lineNumber) - ed.getScrollTop();
          setSelectedLineTopPx(top);
        }
      });
    },
    [applyDecorations]
  );

  // Re-apply decorations when fileData changes
  useEffect(() => {
    if (editorRef.current) {
      decorationIdsRef.current = [];
      requestAnimationFrame(() => applyDecorations());
    }
  }, [fileData, applyDecorations]);

  return (
    <div className="flex flex-1 min-w-0 overflow-hidden">
      {/* Editor showing current content */}
      <div className="flex-1 min-w-0 overflow-hidden relative">
        <Editor
          key={fileData.language + ":" + fileData.displayMode + ":" + editorDefaultValue.slice(0, 50)}
          defaultValue={editorDefaultValue}
          language={fileData.language}
          theme={theme}
          onMount={handleEditorMount}
          options={{
            readOnly: true,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            lineNumbers: "on",
            glyphMargin: true,
            folding: true,
            renderLineHighlight: "none",
            overviewRulerBorder: false,
            hideCursorInOverviewRuler: true,
            fontSize: settings.fontSize || 13,
            fontFamily: settings.fontFamily || undefined,
            lineHeight: settings.lineHeight || 18,
          }}
        />
        {hunkCount > 0 && (
          <div
            className="absolute bottom-4 right-4 flex items-center gap-1 rounded-full shadow-lg overflow-hidden"
            style={{
              background: "var(--theme-accent)",
              color: "var(--theme-bg)",
              zIndex: 10,
            }}
          >
            <button
              onClick={scrollToPrevHunk}
              className="flex items-center justify-center w-8 h-8 cursor-pointer transition-opacity hover:opacity-80"
              title="Previous change"
            >
              <ArrowUp size={14} weight="bold" />
            </button>
            <span className="text-[10px] font-mono font-bold px-1 select-none">
              {hunkIndex + 1}/{hunkCount}
            </span>
            <button
              onClick={scrollToNextHunk}
              className="flex items-center justify-center w-8 h-8 cursor-pointer transition-opacity hover:opacity-80"
              title="Next change"
            >
              <ArrowDown size={14} weight="bold" />
            </button>
          </div>
        )}
      </div>

      {/* Context panel — shows HEAD content aligned with editor cursor */}
      {hasHeadContent && (
        <>
          <div
            className="w-1 flex-shrink-0 cursor-col-resize hover:bg-[var(--theme-accent)] transition-colors"
            style={{ background: "var(--theme-border)" }}
            onMouseDown={onBubblesResize}
          />
          <div
            ref={bubblesContainerRef}
            className="flex-shrink-0 flex flex-col overflow-hidden"
            style={{ width: bubblesWidth, background: "var(--theme-bg-lighter)" }}
          >
            {/* Panel header */}
            <div
              className="flex items-center justify-between px-3 py-1 text-[10px] font-semibold uppercase tracking-wider flex-shrink-0"
              style={{
                color: "var(--theme-fg-faint)",
                borderBottom: "1px solid var(--theme-border)",
              }}
            >
              <span>{commitHash ? `${commitHash.slice(0, 7)}^` : "HEAD"}</span>
              {mappedLine !== null && (
                <span className="font-mono normal-case" style={{ color: "var(--theme-fg-faint)" }}>
                  L{mappedLine}
                </span>
              )}
            </div>

            {selectedLine !== null ? (
              <div
                ref={contextScrollRef}
                className="flex-1 overflow-hidden font-mono"
                style={{ fontSize: settings.fontSize || 13, lineHeight: `${settings.lineHeight || 18}px` }}
              >
                {oldFileLines.map((text, i) => {
                  const lineNum = i + 1;
                  const isChanged = changedOldLineSet.has(lineNum);
                  const isMapped = lineNum === mappedLine;
                  const lineHtml = contextLineHtmls[i];
                  return (
                    <div
                      key={lineNum}
                      className="flex"
                      style={{
                        height: settings.lineHeight || 18,
                        background: isChanged
                          ? "rgba(239, 68, 68, 0.10)"
                          : isMapped
                            ? "rgba(255, 255, 255, 0.03)"
                            : undefined,
                        borderLeft: isMapped
                          ? "2px solid var(--theme-accent)"
                          : "2px solid transparent",
                      }}
                    >
                      <span
                        className="inline-block text-right select-none flex-shrink-0 pr-2"
                        style={{
                          width: 36,
                          color: isChanged
                            ? "var(--theme-error, #e06c75)"
                            : "var(--theme-fg-faint)",
                          fontSize: 10,
                        }}
                      >
                        {lineNum}
                      </span>
                      <span className="whitespace-pre min-w-0" style={{ color: "var(--theme-fg-muted)" }}>
                        {lineHtml ? (
                          <span dangerouslySetInnerHTML={{ __html: lineHtml }} />
                        ) : (
                          text
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                className="flex-1 flex items-center justify-center"
                style={{ color: "var(--theme-fg-faint)" }}
              >
                <span className="text-xs">Click a line to see HEAD</span>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
