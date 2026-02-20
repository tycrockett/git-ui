import { useEffect, useRef, useCallback, useState } from "react";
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

  const fileList = useResizeHandle(panelWidths.fileList, 120, 400, "left", (w) => {
    setPanelWidths((prev) => ({ ...prev, fileList: w }));
    savePanelWidths();
  });
  const bubbles = useResizeHandle(panelWidths.bubbles, 160, 500, "right", (w) => {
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

  // Auto-refresh on file system changes
  useDirectoryWatch(settings.directory, loadChangedFiles, 500);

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
}) {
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
        <span>Changes ({files.length})</span>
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
  actions: React.ReactNode;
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
      {(hovered || confirmDiscard) && (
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

// --- Editor with bubbles ---
// Layout: editor shows CURRENT content (additions/modifications highlighted in place),
// bubbles on the right show OLD/DELETED content that was removed or replaced.
// Exception: deleted files (displayMode "head") show HEAD with all-red decorations, no bubbles.

function EditorWithBubbles({
  fileData,
  theme,
  settings,
  bubblesWidth,
  bubblesContainerRef,
  onBubblesResize,
}: {
  fileData: FileChangeData;
  theme: string;
  settings: any;
  bubblesWidth: number;
  bubblesContainerRef: React.RefObject<HTMLDivElement | null>;
  onBubblesResize: (e: React.MouseEvent) => void;
}) {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const decorationIdsRef = useRef<string[]>([]);
  const [bubblePositions, setBubblePositions] = useState<BubblePos[]>([]);
  const [colorizedHunks, setColorizedHunks] = useState<Map<number, string>>(new Map());
  const [hunkIndex, setHunkIndex] = useState(0);

  const isCurrentMode = fileData.displayMode === "current";

  // Reset hunk index when fileData changes
  useEffect(() => {
    setHunkIndex(0);
  }, [fileData]);

  const editorDefaultValue = isCurrentMode
    ? fileData.currentContent
    : fileData.headContent;

  // Helper: which line in the editor does a hunk anchor to?
  const hunkAnchorLine = useCallback(
    (hunk: ChangeHunk) => isCurrentMode ? hunk.startLineInNew : hunk.startLineInOld,
    [isCurrentMode]
  );

  const applyDecorations = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return;

    const decorations: editor.IModelDeltaDecoration[] = [];

    if (isCurrentMode) {
      // Editor shows current working copy
      const hasHead = fileData.headContent.length > 0;

      if (!hasHead) {
        // New/untracked file — entire file is added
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
        // Modified file — highlight per-hunk in the new (current) file
        for (const hunk of fileData.hunks) {
          if (hunk.type === "added") {
            // New lines added — green highlight
            decorations.push({
              range: {
                startLineNumber: hunk.startLineInNew,
                startColumn: 1,
                endLineNumber: hunk.endLineInNew,
                endColumn: 1,
              },
              options: {
                isWholeLine: true,
                linesDecorationsClassName: "git-gutter-added",
                className: "changes-line-added",
              },
            });
          } else if (hunk.type === "modified") {
            // Changed lines — modified highlight on new lines
            decorations.push({
              range: {
                startLineNumber: hunk.startLineInNew,
                startColumn: 1,
                endLineNumber: hunk.endLineInNew,
                endColumn: 1,
              },
              options: {
                isWholeLine: true,
                linesDecorationsClassName: "git-gutter-modified",
                className: "changes-line-modified",
              },
            });
          } else if (hunk.type === "deleted") {
            // Deleted lines — small red gutter mark at deletion point
            decorations.push({
              range: {
                startLineNumber: hunk.startLineInNew,
                startColumn: 1,
                endLineNumber: hunk.startLineInNew,
                endColumn: 1,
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
      // Deleted file — editor shows HEAD, mark all lines red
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

    decorationIdsRef.current = ed.deltaDecorations(
      decorationIdsRef.current,
      decorations
    );
  }, [fileData, isCurrentMode]);

  const updateBubblePositions = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return;

    // No bubbles for deleted files (HEAD mode) — nothing new to show
    if (!isCurrentMode) {
      setBubblePositions([]);
      return;
    }

    const scrollTop = ed.getScrollTop();
    const layoutInfo = ed.getLayoutInfo();
    const viewportHeight = layoutInfo.height;

    const positions: BubblePos[] = [];
    for (let i = 0; i < fileData.hunks.length; i++) {
      const hunk = fileData.hunks[i];
      // Bubbles show old/deleted content — skip pure additions (nothing old to show)
      if (hunk.oldLines.length === 0) continue;

      // Position relative to the new-file line (editor shows current content)
      const anchorLine = hunkAnchorLine(hunk);
      const topPx = ed.getTopForLineNumber(anchorLine) - scrollTop;

      // Cull off-screen bubbles (with generous margin)
      if (topPx < -200 || topPx > viewportHeight + 200) continue;

      positions.push({ index: i, top: topPx, hunk, maxHeight: 0 });
    }

    // Overlap resolution
    for (let i = 1; i < positions.length; i++) {
      const prev = positions[i - 1];
      const prevNatural = naturalBubbleHeight(prev.hunk, isCurrentMode);
      const prevHeight = prev.maxHeight > 0 ? Math.min(prevNatural, prev.maxHeight) : prevNatural;
      const minTop = prev.top + prevHeight + MIN_GAP;
      if (positions[i].top < minTop) {
        positions[i].top = minTop;
      }
    }

    // Compute maxHeight
    for (let i = 0; i < positions.length; i++) {
      const natural = naturalBubbleHeight(positions[i].hunk, isCurrentMode);
      if (i < positions.length - 1) {
        const available = positions[i + 1].top - positions[i].top - MIN_GAP;
        positions[i].maxHeight = Math.max(BUBBLE_HEADER + BUBBLE_LINE_H, Math.min(natural, available));
      } else {
        positions[i].maxHeight = natural;
      }
    }

    setBubblePositions(positions);
  }, [fileData.hunks, isCurrentMode, hunkAnchorLine]);

  // Colorize old-file content for deleted-hunk bubbles (modified hunks use diff view instead)
  useEffect(() => {
    const m = monacoRef.current;
    if (!m || !isCurrentMode) return;

    const doColorize = async () => {
      const map = new Map<number, string>();
      for (let i = 0; i < fileData.hunks.length; i++) {
        const hunk = fileData.hunks[i];
        // Only colorize pure deletions — modified hunks render their own diff
        if (hunk.type !== "deleted" || hunk.oldLines.length === 0) continue;
        try {
          const html = await m.editor.colorize(
            hunk.oldLines.join("\n"),
            fileData.language,
            {}
          );
          map.set(i, html);
        } catch {
          // fallback: no colorization
        }
      }
      setColorizedHunks(map);
    };
    doColorize();
  }, [fileData.hunks, fileData.language, isCurrentMode]);

  // Hunk navigation helpers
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
        ed.revealLineInCenter(line);
        return;
      }
    }
    // Wrap to first
    setHunkIndex(0);
    ed.revealLineInCenter(hunkAnchorLine(fileData.hunks[0]));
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
        ed.revealLineInCenter(line);
        return;
      }
    }
    // Wrap to last
    const lastIdx = fileData.hunks.length - 1;
    setHunkIndex(lastIdx);
    ed.revealLineInCenter(hunkAnchorLine(fileData.hunks[lastIdx]));
  }, [fileData.hunks, hunkCount, hunkAnchorLine]);

  const handleEditorMount = useCallback(
    (ed: editor.IStandaloneCodeEditor, monaco: Monaco) => {
      editorRef.current = ed;
      monacoRef.current = monaco;
      decorationIdsRef.current = [];
      registerTheme(monaco);

      requestAnimationFrame(() => {
        applyDecorations();
        updateBubblePositions();
      });

      ed.onDidScrollChange(() => {
        updateBubblePositions();
      });
    },
    [applyDecorations, updateBubblePositions]
  );

  // Re-apply when fileData changes
  useEffect(() => {
    if (editorRef.current) {
      decorationIdsRef.current = [];
      requestAnimationFrame(() => {
        applyDecorations();
        updateBubblePositions();
      });
    }
  }, [fileData, applyDecorations, updateBubblePositions]);

  // Panel stays open as long as the file has any deletions/modifications, regardless of scroll
  const hasBubbleContent = isCurrentMode && fileData.hunks.some(h => h.oldLines.length > 0);

  return (
    <div className="flex flex-1 min-w-0 overflow-hidden">
      {/* Center: Monaco editor showing current content */}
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

      {/* Resize handle + bubbles panel — stays open while file has removals/modifications */}
      {hasBubbleContent && (
        <>
          <div
            className="w-1 flex-shrink-0 cursor-col-resize hover:bg-[var(--theme-accent)] transition-colors"
            style={{ background: "var(--theme-border)" }}
            onMouseDown={onBubblesResize}
          />
          <div
            ref={bubblesContainerRef}
            className="flex-shrink-0 relative overflow-hidden"
            style={{ width: bubblesWidth, background: "var(--theme-bg-lighter)" }}
          >
            {/* Panel header */}
            <div
              className="sticky top-0 z-10 px-3 py-1 text-[10px] font-semibold uppercase tracking-wider"
              style={{
                color: "var(--theme-fg-faint)",
                background: "var(--theme-bg-lighter)",
                borderBottom: "1px solid var(--theme-border)",
              }}
            >
              Removed
            </div>
            {bubblePositions.map((bp) => {
              const colorizedHtml = colorizedHunks.get(bp.index);
              const anchorLine = hunkAnchorLine(bp.hunk);
              return (
                <Bubble
                  key={bp.index}
                  hunk={bp.hunk}
                  top={bp.top}
                  maxHeight={bp.maxHeight}
                  colorizedHtml={colorizedHtml}
                  lineLabel={`L${bp.hunk.startLineInOld}${bp.hunk.endLineInOld > bp.hunk.startLineInOld ? `-${bp.hunk.endLineInOld}` : ""}`}
                  anchorTop={
                    editorRef.current
                      ? editorRef.current.getTopForLineNumber(anchorLine) -
                        editorRef.current.getScrollTop()
                      : bp.top
                  }
                />
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

// --- Bubble types and helpers ---

type BubblePos = {
  index: number;
  top: number;
  hunk: ChangeHunk;
  maxHeight: number;
};

const BUBBLE_HEADER = 28;
const BUBBLE_LINE_H = 18;
const MIN_GAP = 8;

function naturalBubbleHeight(hunk: ChangeHunk, isCurrentMode: boolean): number {
  if (!isCurrentMode) {
    return Math.max(hunk.newLines.length, 1) * BUBBLE_LINE_H + BUBBLE_HEADER;
  }
  // Modified hunks show both old (-) and new (+) lines in diff view
  const lines = hunk.type === "modified"
    ? hunk.oldLines.length + hunk.newLines.length
    : Math.max(hunk.oldLines.length, 1);
  return lines * BUBBLE_LINE_H + BUBBLE_HEADER;
}

type DiffEntry = { type: "old" | "new"; text: string };

/** Interleave old/new lines 1:1 (- then + for each pair), then append any remainder. */
function buildInterleavedDiff(oldLines: string[], newLines: string[]): DiffEntry[] {
  const result: DiffEntry[] = [];
  const paired = Math.min(oldLines.length, newLines.length);
  for (let i = 0; i < paired; i++) {
    result.push({ type: "old", text: oldLines[i] });
    result.push({ type: "new", text: newLines[i] });
  }
  for (let i = paired; i < oldLines.length; i++) {
    result.push({ type: "old", text: oldLines[i] });
  }
  for (let i = paired; i < newLines.length; i++) {
    result.push({ type: "new", text: newLines[i] });
  }
  return result;
}

function Bubble({
  hunk,
  top,
  maxHeight,
  colorizedHtml,
  lineLabel,
  anchorTop,
}: {
  hunk: ChangeHunk;
  top: number;
  maxHeight: number;
  colorizedHtml?: string;
  lineLabel: string;
  anchorTop: number;
}) {
  const isModified = hunk.type === "modified";

  const borderColor =
    hunk.type === "deleted"
      ? "var(--theme-error, #e06c75)"
      : "var(--theme-warning, #e5c07b)";

  const bgColor =
    hunk.type === "deleted"
      ? "rgba(224, 108, 117, 0.06)"
      : "rgba(229, 192, 123, 0.06)";

  const label = hunk.type === "deleted" ? "-" : "~";

  const showConnector = Math.abs(top - anchorTop) > 4;

  return (
    <>
      {showConnector && (
        <svg
          className="absolute left-0 pointer-events-none"
          style={{
            top: Math.min(anchorTop, top),
            width: 12,
            height: Math.abs(top - anchorTop) + 10,
          }}
        >
          <line
            x1="1"
            y1={anchorTop < top ? 8 : Math.abs(top - anchorTop) + 2}
            x2="1"
            y2={anchorTop < top ? Math.abs(top - anchorTop) + 2 : 8}
            stroke={borderColor}
            strokeWidth="1"
            opacity="0.4"
          />
        </svg>
      )}
      <div
        className="absolute right-2 left-3 overflow-hidden flex flex-col"
        style={{
          top,
          maxHeight,
          border: `1px solid ${borderColor}`,
          borderRadius: 6,
          background: bgColor,
        }}
      >
        {/* Header */}
        <div
          className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-mono flex-shrink-0"
          style={{
            color: borderColor,
            borderBottom: `1px solid ${borderColor}`,
            opacity: 0.8,
          }}
        >
          <span className="font-bold">{label}</span>
          <span>{lineLabel}</span>
        </div>
        {/* Content */}
        <div
          className="overflow-auto text-xs font-mono flex-1 min-h-0"
          style={{ lineHeight: "18px", fontSize: 11 }}
        >
          {isModified ? (
            /* Interleaved diff: pair old/new lines 1:1, then append any remainder */
            <div style={{ whiteSpace: "pre" }}>
              {buildInterleavedDiff(hunk.oldLines, hunk.newLines).map((entry, i) => (
                <div
                  key={i}
                  className="px-2"
                  style={{
                    background: entry.type === "old"
                      ? "rgba(239, 68, 68, 0.10)"
                      : "rgba(22, 163, 74, 0.10)",
                  }}
                >
                  <span
                    className="inline-block w-3 text-center select-none"
                    style={{
                      color: entry.type === "old"
                        ? "var(--theme-error, #e06c75)"
                        : "var(--theme-success, #98c379)",
                      opacity: 0.7,
                    }}
                  >
                    {entry.type === "old" ? "-" : "+"}
                  </span>
                  <span style={{ color: "var(--theme-fg-muted)" }}>{entry.text}</span>
                </div>
              ))}
            </div>
          ) : (
            /* Pure deletion: show colorized old lines */
            <div className="px-2 py-1">
              {colorizedHtml ? (
                <div
                  dangerouslySetInnerHTML={{ __html: colorizedHtml }}
                  style={{ whiteSpace: "pre" }}
                />
              ) : (
                <pre className="whitespace-pre m-0" style={{ color: "var(--theme-fg-muted)" }}>
                  {hunk.oldLines.join("\n")}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
