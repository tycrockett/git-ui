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
      />
      <div
        className="w-px flex-shrink-0"
        style={{ background: "var(--theme-border)" }}
      />
      {fileData ? (
        <EditorWithBubbles
          fileData={fileData}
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

function FileListPanel({
  files,
  selectedIndex,
  loading,
  onSelect,
  onRefresh,
}: {
  files: ChangedFile[];
  selectedIndex: number;
  loading: boolean;
  onSelect: (i: number) => void;
  onRefresh: () => void;
}) {
  return (
    <div
      className="flex flex-col flex-shrink-0 overflow-hidden"
      style={{ width: 200, background: "var(--theme-bg-lighter)" }}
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
}: {
  fileData: FileChangeData;
  theme: string;
  settings: any;
}) {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const viewZoneIdsRef = useRef<string[]>([]);
  const [bubblePositions, setBubblePositions] = useState<BubblePos[]>([]);
  const [colorizedHunks, setColorizedHunks] = useState<Map<number, string>>(new Map());
  const bubblesContainerRef = useRef<HTMLDivElement>(null);

  const applyViewZonesAndDecorations = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return;

    // Remove old view zones
    ed.changeViewZones((accessor) => {
      for (const id of viewZoneIdsRef.current) {
        accessor.removeZone(id);
      }
      viewZoneIdsRef.current = [];

      // Add view zones for deleted hunks
      for (const hunk of fileData.hunks) {
        if (hunk.type === "deleted" || (hunk.type === "modified" && hunk.oldLines.length > 0)) {
          const deletedLines = hunk.type === "deleted" ? hunk.oldLines : hunk.oldLines;
          const domNode = document.createElement("div");
          domNode.style.opacity = "0.5";
          domNode.style.paddingLeft = "60px";
          domNode.style.fontSize = "12px";
          domNode.style.lineHeight = "18px";
          domNode.style.fontFamily = "var(--font-mono, monospace)";
          domNode.style.background = "rgba(220, 60, 60, 0.08)";

          for (const line of deletedLines) {
            const lineEl = document.createElement("div");
            lineEl.style.textDecoration = "line-through";
            lineEl.style.color = "var(--theme-error, #e06c75)";
            lineEl.style.whiteSpace = "pre";
            lineEl.textContent = `- ${line}`;
            domNode.appendChild(lineEl);
          }

          const afterLine = hunk.startLineInNew - 1;
          const id = accessor.addZone({
            afterLineNumber: Math.max(0, afterLine),
            heightInLines: deletedLines.length,
            domNode,
          });
          viewZoneIdsRef.current.push(id);
        }
      }
    });

    // Apply gutter decorations for added/modified lines
    const decorations: editor.IModelDeltaDecoration[] = [];
    for (const hunk of fileData.hunks) {
      if (hunk.type === "added" || hunk.type === "modified") {
        decorations.push({
          range: {
            startLineNumber: hunk.startLineInNew,
            startColumn: 1,
            endLineNumber: hunk.endLineInNew,
            endColumn: 1,
          },
          options: {
            isWholeLine: true,
            linesDecorationsClassName:
              hunk.type === "added" ? "git-gutter-added" : "git-gutter-modified",
            className:
              hunk.type === "added"
                ? "changes-line-added"
                : "changes-line-modified",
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
      if (hunk.type === "deleted" && hunk.newLines.length === 0) continue;

      const topPx = ed.getTopForLineNumber(hunk.startLineInNew) - scrollTop;

      // Cull off-screen bubbles (with generous margin)
      if (topPx < -200 || topPx > viewportHeight + 200) continue;

      positions.push({ index: i, top: topPx, hunk });
    }

    // Overlap resolution: push bubbles down if they overlap
    const MIN_GAP = 8;
    for (let i = 1; i < positions.length; i++) {
      const prev = positions[i - 1];
      const prevHeight = estimateBubbleHeight(prev.hunk);
      const minTop = prev.top + prevHeight + MIN_GAP;
      if (positions[i].top < minTop) {
        positions[i].top = minTop;
      }
    }

    setBubblePositions(positions);
  }, [fileData.hunks]);

  // Colorize hunk content for syntax highlighting
  useEffect(() => {
    const m = monacoRef.current;
    if (!m) return;

    const doColorize = async () => {
      const map = new Map<number, string>();
      for (let i = 0; i < fileData.hunks.length; i++) {
        const hunk = fileData.hunks[i];
        const lines = hunk.newLines.length > 0 ? hunk.newLines : hunk.oldLines;
        if (lines.length === 0) continue;
        try {
          const html = await m.editor.colorize(
            lines.join("\n"),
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

  const handleEditorMount = useCallback(
    (ed: editor.IStandaloneCodeEditor, monaco: Monaco) => {
      editorRef.current = ed;
      monacoRef.current = monaco;
      registerTheme(monaco);

      // Apply view zones after a frame so the editor is fully laid out
      requestAnimationFrame(() => {
        applyViewZonesAndDecorations();
        updateBubblePositions();
      });

      ed.onDidScrollChange(() => {
        updateBubblePositions();
      });
    },
    [applyViewZonesAndDecorations, updateBubblePositions]
  );

  // Re-apply when fileData changes
  useEffect(() => {
    if (editorRef.current) {
      requestAnimationFrame(() => {
        applyViewZonesAndDecorations();
        updateBubblePositions();
      });
    }
  }, [fileData, applyViewZonesAndDecorations, updateBubblePositions]);

  return (
    <div className="flex flex-1 min-w-0 overflow-hidden">
      {/* Center: Monaco editor */}
      <div className="flex-1 min-w-0 overflow-hidden">
        <Editor
          key={fileData.language + ":" + fileData.currentContent.slice(0, 50)}
          defaultValue={fileData.currentContent}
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
      </div>

      {/* Right: Bubbles panel */}
      <div
        className="w-px flex-shrink-0"
        style={{ background: "var(--theme-border)" }}
      />
      <div
        ref={bubblesContainerRef}
        className="flex-shrink-0 relative overflow-hidden"
        style={{ width: 280, background: "var(--theme-bg-lighter)" }}
      >
        {bubblePositions.map((bp) => {
          const colorizedHtml = colorizedHunks.get(bp.index);
          return (
            <Bubble
              key={bp.index}
              hunk={bp.hunk}
              top={bp.top}
              colorizedHtml={colorizedHtml}
              anchorTop={
                editorRef.current
                  ? editorRef.current.getTopForLineNumber(bp.hunk.startLineInNew) -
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
};

function estimateBubbleHeight(hunk: ChangeHunk): number {
  const lines = Math.max(hunk.newLines.length, hunk.oldLines.length, 1);
  return Math.min(lines * 18 + 28, 200);
}

function Bubble({
  hunk,
  top,
  colorizedHtml,
  anchorTop,
}: {
  hunk: ChangeHunk;
  top: number;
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
        className="absolute right-2 left-3 overflow-hidden"
        style={{
          top,
          border: `1px solid ${borderColor}`,
          borderRadius: 6,
          background: bgColor,
          maxHeight: 200,
        }}
      >
        {/* Header */}
        <div
          className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-mono"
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
          className="overflow-auto text-xs font-mono px-2 py-1"
          style={{
            maxHeight: 164,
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
