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
  type ChangedFile,
  type FileChangeData,
} from "../../stores/changesStore";
import type { ChangeHunk } from "../../utils/changeHunks";
import { ArrowDown } from "@phosphor-icons/react";

function useResizeHandle(
  defaultWidth: number,
  min: number,
  max: number,
  side: "left" | "right"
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
      };

      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [min, max, side]
  );

  return { width, onMouseDown, containerRef };
}

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  M: { label: "M", color: "var(--theme-warning, #e5c07b)" },
  A: { label: "A", color: "var(--theme-success, #98c379)" },
  D: { label: "D", color: "var(--theme-error, #e06c75)" },
  R: { label: "R", color: "var(--theme-info, #61afef)" },
  "?": { label: "U", color: "var(--theme-success, #98c379)" },
  U: { label: "C", color: "var(--theme-error, #e06c75)" },
};

export function ChangesTab() {
  const [settings] = useAtom(settingsAtom);
  const [theme] = useAtom(themeAtom);
  const [changedFiles] = useAtom(changedFilesAtom);
  const [selectedIndex] = useAtom(selectedFileIndexAtom);
  const [fileData] = useAtom(fileChangeDataAtom);
  const [loading] = useAtom(changesLoadingAtom);
  const [, loadChangedFiles] = useAtom(loadChangedFilesAtom);
  const [, selectFile] = useAtom(selectFileAtom);
  const fileList = useResizeHandle(200, 120, 400, "left");
  const bubbles = useResizeHandle(280, 160, 500, "right");

  useEffect(() => {
    loadChangedFiles();
  }, [settings.directory]);

  return (
    <div className="flex h-full" style={{ background: "var(--theme-bg)" }}>
      <FileListPanel
        files={changedFiles}
        selectedIndex={selectedIndex}
        loading={loading}
        onSelect={selectFile}
        onRefresh={loadChangedFiles}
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

function FileListPanel({
  files,
  selectedIndex,
  loading,
  onSelect,
  onRefresh,
  width,
  containerRef,
}: {
  files: ChangedFile[];
  selectedIndex: number;
  loading: boolean;
  onSelect: (i: number) => void;
  onRefresh: () => void;
  width: number;
  containerRef: React.RefObject<HTMLDivElement | null>;
}) {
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
        <span>Changed Files ({files.length})</span>
        <button
          onClick={onRefresh}
          className="cursor-pointer hover:opacity-80 text-xs px-1"
          style={{ color: "var(--theme-fg-faint)" }}
          title="Refresh"
        >
          {loading ? "..." : "\u21BB"}
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {files.map((file, i) => {
          const name = file.relativePath.split("/").pop() || file.relativePath;
          const dir = file.relativePath.includes("/")
            ? file.relativePath.slice(0, file.relativePath.lastIndexOf("/"))
            : "";
          const statusInfo = STATUS_LABELS[file.status] || { label: file.status, color: "var(--theme-fg-faint)" };
          const isSelected = i === selectedIndex;

          return (
            <div
              key={file.relativePath}
              onClick={() => onSelect(i)}
              className="flex items-center gap-1.5 px-3 py-1 cursor-pointer text-xs"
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
              <span className="truncate">{name}</span>
              {dir && (
                <span
                  className="truncate text-[10px] ml-auto flex-shrink-0"
                  style={{ color: "var(--theme-fg-faint)" }}
                >
                  {dir}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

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
  const [bubblePositions, setBubblePositions] = useState<BubblePos[]>([]);
  const [colorizedHunks, setColorizedHunks] = useState<Map<number, string>>(new Map());

  const applyDecorations = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return;

    // Highlight deleted & modified lines in the old (HEAD) content
    const decorations: editor.IModelDeltaDecoration[] = [];
    for (const hunk of fileData.hunks) {
      if (hunk.type === "deleted") {
        decorations.push({
          range: {
            startLineNumber: hunk.startLineInOld,
            startColumn: 1,
            endLineNumber: hunk.endLineInOld,
            endColumn: 1,
          },
          options: {
            isWholeLine: true,
            linesDecorationsClassName: "git-gutter-deleted-line",
            className: "changes-line-deleted",
          },
        });
      } else if (hunk.type === "modified") {
        decorations.push({
          range: {
            startLineNumber: hunk.startLineInOld,
            startColumn: 1,
            endLineNumber: hunk.endLineInOld,
            endColumn: 1,
          },
          options: {
            isWholeLine: true,
            linesDecorationsClassName: "git-gutter-modified",
            className: "changes-line-modified",
          },
        });
      }
    }
    ed.createDecorationsCollection(decorations);
  }, [fileData.hunks]);

  const updateBubblePositions = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return;

    const scrollTop = ed.getScrollTop();
    const layoutInfo = ed.getLayoutInfo();
    const viewportHeight = layoutInfo.height;

    const positions: BubblePos[] = [];
    for (let i = 0; i < fileData.hunks.length; i++) {
      const hunk = fileData.hunks[i];
      // Bubbles show new content — skip pure deletions (nothing new to show)
      if (hunk.type === "deleted" && hunk.newLines.length === 0) continue;

      // Position relative to the old-file line (editor shows HEAD)
      const topPx = ed.getTopForLineNumber(hunk.startLineInOld) - scrollTop;

      // Cull off-screen bubbles (with generous margin)
      if (topPx < -200 || topPx > viewportHeight + 200) continue;

      positions.push({ index: i, top: topPx, hunk, maxHeight: 0 });
    }

    // Overlap resolution: push bubbles down, then cap heights to available space
    for (let i = 1; i < positions.length; i++) {
      const prev = positions[i - 1];
      const prevNatural = naturalBubbleHeight(prev.hunk);
      const prevHeight = prev.maxHeight > 0 ? Math.min(prevNatural, prev.maxHeight) : prevNatural;
      const minTop = prev.top + prevHeight + MIN_GAP;
      if (positions[i].top < minTop) {
        positions[i].top = minTop;
      }
    }

    // Compute maxHeight: space until next bubble (or unlimited for last)
    for (let i = 0; i < positions.length; i++) {
      const natural = naturalBubbleHeight(positions[i].hunk);
      if (i < positions.length - 1) {
        const available = positions[i + 1].top - positions[i].top - MIN_GAP;
        positions[i].maxHeight = Math.max(BUBBLE_HEADER + BUBBLE_LINE_H, Math.min(natural, available));
      } else {
        positions[i].maxHeight = natural;
      }
    }

    setBubblePositions(positions);
  }, [fileData.hunks]);

  // Colorize new-file content for bubble syntax highlighting
  useEffect(() => {
    const m = monacoRef.current;
    if (!m) return;

    const doColorize = async () => {
      const map = new Map<number, string>();
      for (let i = 0; i < fileData.hunks.length; i++) {
        const hunk = fileData.hunks[i];
        if (hunk.newLines.length === 0) continue;
        try {
          const html = await m.editor.colorize(
            hunk.newLines.join("\n"),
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
  }, [fileData.hunks, fileData.language]);

  const scrollToNextHunk = useCallback(() => {
    const ed = editorRef.current;
    if (!ed || fileData.hunks.length === 0) return;

    const scrollTop = ed.getScrollTop();
    // Find the first hunk whose top is below the current viewport top + a small offset
    const threshold = scrollTop + 20;
    for (const hunk of fileData.hunks) {
      const line = hunk.startLineInOld;
      const top = ed.getTopForLineNumber(line);
      if (top > threshold) {
        ed.revealLineInCenter(line);
        return;
      }
    }
    // Wrap around to the first hunk
    ed.revealLineInCenter(fileData.hunks[0].startLineInOld);
  }, [fileData.hunks]);

  const handleEditorMount = useCallback(
    (ed: editor.IStandaloneCodeEditor, monaco: Monaco) => {
      editorRef.current = ed;
      monacoRef.current = monaco;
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
      requestAnimationFrame(() => {
        applyDecorations();
        updateBubblePositions();
      });
    }
  }, [fileData, applyDecorations, updateBubblePositions]);

  return (
    <div className="flex flex-1 min-w-0 overflow-hidden">
      {/* Center: Monaco editor */}
      <div className="flex-1 min-w-0 overflow-hidden relative">
        <Editor
          key={fileData.language + ":" + fileData.headContent.slice(0, 50)}
          defaultValue={fileData.headContent}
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
        {fileData.hunks.length > 0 && (
          <button
            onClick={scrollToNextHunk}
            className="absolute bottom-4 right-4 flex items-center justify-center w-8 h-8 rounded-full cursor-pointer shadow-lg transition-opacity hover:opacity-90"
            style={{
              background: "var(--theme-accent)",
              color: "var(--theme-bg)",
              zIndex: 10,
            }}
            title="Next change"
          >
            <ArrowDown size={16} weight="bold" />
          </button>
        )}
      </div>

      {/* Resize handle: bubbles panel */}
      <div
        className="w-1 flex-shrink-0 cursor-col-resize hover:bg-[var(--theme-accent)] transition-colors"
        style={{ background: "var(--theme-border)" }}
        onMouseDown={onBubblesResize}
      />
      {/* Right: Bubbles panel */}
      <div
        ref={bubblesContainerRef}
        className="flex-shrink-0 relative overflow-hidden"
        style={{ width: bubblesWidth, background: "var(--theme-bg-lighter)" }}
      >
        {bubblePositions.map((bp) => {
          const colorizedHtml = colorizedHunks.get(bp.index);
          return (
            <Bubble
              key={bp.index}
              hunk={bp.hunk}
              top={bp.top}
              maxHeight={bp.maxHeight}
              colorizedHtml={colorizedHtml}
              anchorTop={
                editorRef.current
                  ? editorRef.current.getTopForLineNumber(bp.hunk.startLineInOld) -
                    editorRef.current.getScrollTop()
                  : bp.top
              }
            />
          );
        })}
      </div>
    </div>
  );
}

type BubblePos = {
  index: number;
  top: number;
  hunk: ChangeHunk;
  maxHeight: number;
};

const BUBBLE_HEADER = 28;
const BUBBLE_LINE_H = 18;
const MIN_GAP = 8;

function naturalBubbleHeight(hunk: ChangeHunk): number {
  const lines = Math.max(hunk.newLines.length, hunk.oldLines.length, 1);
  return lines * BUBBLE_LINE_H + BUBBLE_HEADER;
}

function Bubble({
  hunk,
  top,
  maxHeight,
  colorizedHtml,
  anchorTop,
}: {
  hunk: ChangeHunk;
  top: number;
  maxHeight: number;
  colorizedHtml?: string;
  anchorTop: number;
}) {
  const borderColor =
    hunk.type === "added"
      ? "var(--theme-success, #98c379)"
      : hunk.type === "deleted"
        ? "var(--theme-error, #e06c75)"
        : "var(--theme-warning, #e5c07b)";

  const bgColor =
    hunk.type === "added"
      ? "rgba(152, 195, 121, 0.06)"
      : hunk.type === "deleted"
        ? "rgba(224, 108, 117, 0.06)"
        : "rgba(229, 192, 123, 0.06)";

  const label =
    hunk.type === "added" ? "+" : hunk.type === "deleted" ? "-" : "~";

  const showConnector = Math.abs(top - anchorTop) > 4;

  return (
    <>
      {/* Connector line from anchor to displaced bubble */}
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
          <span>
            L{hunk.startLineInNew}
            {hunk.endLineInNew > hunk.startLineInNew && `-${hunk.endLineInNew}`}
          </span>
        </div>
        {/* Content */}
        <div
          className="overflow-auto text-xs font-mono px-2 py-1 flex-1 min-h-0"
          style={{
            lineHeight: "18px",
            fontSize: 11,
          }}
        >
          {colorizedHtml ? (
            <div
              dangerouslySetInnerHTML={{ __html: colorizedHtml }}
              style={{ whiteSpace: "pre" }}
            />
          ) : (
            <pre className="whitespace-pre m-0" style={{ color: "var(--theme-fg-muted)" }}>
              {(hunk.newLines.length > 0 ? hunk.newLines : hunk.oldLines).join("\n")}
            </pre>
          )}
        </div>
      </div>
    </>
  );
}
