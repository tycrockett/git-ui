import { useRef, useCallback } from "react";
import { useAtom } from "jotai";
import {
  selectedNodesDataAtom,
  visualizeSidebarWidthAtom,
  visualizeSidebarVisibleAtom,
  setExclusiveViewAtom,
  clearExclusiveViewAtom,
  exclusiveRootAtom,
  depthFilterAtom,
  type DepthFilter,
} from "../../stores/visualizeStore";
import { openFileAtom } from "../../stores/editorStore";
import {
  X,
  Eye,
  Copy,
  ArrowSquareOut,
  FunnelSimple,
  Function as FunctionIcon,
  FileCode,
} from "@phosphor-icons/react";
import type { ImportGraphNode, GitFileStatus } from "../../services/importGraph";

const STATUS_COLORS: Record<GitFileStatus, string> = {
  unmodified: "var(--theme-fg-faint)",
  modified: "var(--theme-gutter-modified)",
  added: "var(--theme-gutter-added)",
  deleted: "var(--theme-gutter-deleted)",
  untracked: "var(--theme-accent)",
  renamed: "var(--theme-gutter-modified)",
};

const KIND_LABELS: Record<string, string> = {
  function: "fn",
  class: "cls",
  type: "type",
  interface: "iface",
  variable: "var",
  other: "exp",
};

export function VisualizeSidebar() {
  const [selectedNodes] = useAtom(selectedNodesDataAtom);
  const [sidebarWidth, setSidebarWidth] = useAtom(visualizeSidebarWidthAtom);
  const [, closeSidebar] = useAtom(visualizeSidebarVisibleAtom);
  const [, openFile] = useAtom(openFileAtom);
  const [, setExclusive] = useAtom(setExclusiveViewAtom);
  const [, clearExclusive] = useAtom(clearExclusiveViewAtom);
  const [exclusiveRoot] = useAtom(exclusiveRootAtom);
  const [depthFilter, setDepthFilter] = useAtom(depthFilterAtom);
  const resizeRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const handleResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      resizeRef.current = { startX: e.clientX, startWidth: sidebarWidth };

      const onMove = (ev: MouseEvent) => {
        if (!resizeRef.current) return;
        const delta = resizeRef.current.startX - ev.clientX;
        setSidebarWidth(Math.max(200, Math.min(600, resizeRef.current.startWidth + delta)));
      };
      const onUp = () => {
        resizeRef.current = null;
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [sidebarWidth, setSidebarWidth],
  );

  const handleOpenFile = useCallback(
    (node: ImportGraphNode) => {
      openFile(node.absolutePath);
    },
    [openFile],
  );

  const handleCopyPath = useCallback((path: string) => {
    navigator.clipboard.writeText(path);
  }, []);

  const handleSetExclusive = useCallback(
    (nodeId: string) => {
      if (exclusiveRoot === nodeId) {
        clearExclusive();
      } else {
        setExclusive(nodeId);
      }
    },
    [exclusiveRoot, setExclusive, clearExclusive],
  );

  return (
    <div
      className="flex flex-shrink-0 h-full"
      style={{
        width: sidebarWidth,
        borderLeft: "1px solid var(--theme-border)",
        background: "var(--theme-bg)",
      }}
    >
      <div
        className="w-1 cursor-col-resize flex-shrink-0 hover:bg-[var(--theme-accent)]"
        style={{ transition: "background 150ms" }}
        onMouseDown={handleResizeStart}
      />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <div
          className="flex items-center justify-between px-3 py-2 flex-shrink-0"
          style={{ borderBottom: "1px solid var(--theme-border)" }}
        >
          <span className="text-xs font-medium" style={{ color: "var(--theme-fg)" }}>
            {selectedNodes.length === 1
              ? "File Details"
              : `${selectedNodes.length} Files Selected`}
          </span>
          <button
            onClick={() => closeSidebar(false)}
            className="p-0.5 cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg-muted)", borderRadius: 4 }}
          >
            <X size={14} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-2">
          {selectedNodes.length === 1 ? (
            <SingleNodeDetails
              node={selectedNodes[0]}
              onOpenFile={handleOpenFile}
              onCopyPath={handleCopyPath}
              onSetExclusive={handleSetExclusive}
              isExclusive={exclusiveRoot === selectedNodes[0].filePath}
              depthFilter={depthFilter}
              onSetDepth={setDepthFilter}
            />
          ) : selectedNodes.length > 1 ? (
            <MultiNodeSummary nodes={selectedNodes} />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SingleNodeDetails({
  node,
  onOpenFile,
  onCopyPath,
  onSetExclusive,
  isExclusive,
  depthFilter,
  onSetDepth,
}: {
  node: ImportGraphNode;
  onOpenFile: (node: ImportGraphNode) => void;
  onCopyPath: (path: string) => void;
  onSetExclusive: (nodeId: string) => void;
  isExclusive: boolean;
  depthFilter: DepthFilter;
  onSetDepth: (d: DepthFilter) => void;
}) {
  const fileName = node.filePath.split("/").pop() || node.filePath;
  const statusColor = STATUS_COLORS[node.gitStatus];

  const importsByFile = new Map<string, string[]>();
  for (const imp of node.imports) {
    const list = importsByFile.get(imp.fromFile) || [];
    list.push(imp.name);
    importsByFile.set(imp.fromFile, list);
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="flex items-center gap-1.5">
          <FileCode size={14} style={{ color: "var(--theme-fg-muted)" }} />
          <span className="text-sm font-medium truncate" style={{ color: "var(--theme-fg)" }}>
            {fileName}
          </span>
        </div>
        <div className="text-[11px] mt-0.5 truncate" style={{ color: "var(--theme-fg-faint)" }}>
          {node.filePath}
        </div>
        <div className="flex items-center gap-1.5 mt-1">
          <span
            className="w-2 h-2 rounded-full flex-shrink-0"
            style={{ background: statusColor }}
          />
          <span className="text-[11px] capitalize" style={{ color: statusColor }}>
            {node.gitStatus}
          </span>
        </div>
      </div>

      <div className="flex gap-1 flex-wrap">
        <ActionButton icon={<ArrowSquareOut size={12} />} label="Open" onClick={() => onOpenFile(node)} />
        <ActionButton
          icon={<Eye size={12} />}
          label={isExclusive ? "Clear Focus" : "Focus"}
          onClick={() => onSetExclusive(node.filePath)}
          active={isExclusive}
        />
        <ActionButton icon={<Copy size={12} />} label="Copy Path" onClick={() => onCopyPath(node.filePath)} />
      </div>

      {isExclusive && (
        <div className="flex items-center gap-2">
          <FunnelSimple size={12} style={{ color: "var(--theme-fg-muted)" }} />
          <span className="text-[11px]" style={{ color: "var(--theme-fg-muted)" }}>Depth:</span>
          {([1, 2, 3, "all"] as DepthFilter[]).map((d) => (
            <button
              key={String(d)}
              onClick={() => onSetDepth(d)}
              className="text-[11px] px-1.5 py-0.5 rounded cursor-pointer"
              style={{
                background: depthFilter === d ? "var(--theme-accent)" : "var(--theme-bg-surface)",
                color: depthFilter === d ? "var(--theme-bg)" : "var(--theme-fg-muted)",
              }}
            >
              {d === "all" ? "All" : d}
            </button>
          ))}
        </div>
      )}

      {node.exports.length > 0 && (
        <div>
          <div className="text-[11px] font-medium mb-1" style={{ color: "var(--theme-fg-muted)" }}>
            Exports ({node.exports.length})
          </div>
          <div className="flex flex-col gap-0.5">
            {node.exports.map((exp, i) => (
              <div key={i} className="flex items-center gap-1.5 text-[11px] py-0.5 px-1 rounded hover:bg-[var(--theme-bg-hover)]">
                <span
                  className="text-[9px] font-bold px-1 rounded flex-shrink-0"
                  style={{
                    background: "var(--theme-bg-surface)",
                    color: "var(--theme-accent)",
                  }}
                >
                  {KIND_LABELS[exp.kind] || exp.kind}
                </span>
                <span className="truncate" style={{ color: "var(--theme-fg)" }}>
                  {exp.name}
                </span>
                <span className="ml-auto flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }}>
                  :{exp.line}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {importsByFile.size > 0 && (
        <div>
          <div className="text-[11px] font-medium mb-1" style={{ color: "var(--theme-fg-muted)" }}>
            Imports ({node.imports.length})
          </div>
          <div className="flex flex-col gap-1">
            {[...importsByFile.entries()].map(([file, names]) => (
              <div key={file}>
                <div className="text-[10px] truncate" style={{ color: "var(--theme-fg-faint)" }}>
                  {file}
                </div>
                <div className="flex flex-wrap gap-1 mt-0.5 pl-2">
                  {names.map((name, i) => (
                    <span
                      key={i}
                      className="text-[10px] px-1 rounded"
                      style={{
                        background: "var(--theme-bg-surface)",
                        color: "var(--theme-fg-muted)",
                      }}
                    >
                      {name}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function MultiNodeSummary({ nodes }: { nodes: ImportGraphNode[] }) {
  const statusCounts = new Map<GitFileStatus, number>();
  let totalExports = 0;
  let totalImports = 0;

  for (const node of nodes) {
    statusCounts.set(node.gitStatus, (statusCounts.get(node.gitStatus) || 0) + 1);
    totalExports += node.exports.length;
    totalImports += node.imports.length;
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="text-sm" style={{ color: "var(--theme-fg)" }}>
        {nodes.length} files selected
      </div>

      <div>
        <div className="text-[11px] font-medium mb-1" style={{ color: "var(--theme-fg-muted)" }}>
          Git Status
        </div>
        <div className="flex flex-col gap-0.5">
          {[...statusCounts.entries()]
            .filter(([status]) => status !== "unmodified")
            .map(([status, count]) => (
              <div key={status} className="flex items-center gap-1.5 text-[11px]">
                <span
                  className="w-2 h-2 rounded-full flex-shrink-0"
                  style={{ background: STATUS_COLORS[status] }}
                />
                <span className="capitalize" style={{ color: "var(--theme-fg)" }}>
                  {status}
                </span>
                <span style={{ color: "var(--theme-fg-faint)" }}>({count})</span>
              </div>
            ))}
          {statusCounts.has("unmodified") && (
            <div className="flex items-center gap-1.5 text-[11px]">
              <span
                className="w-2 h-2 rounded-full flex-shrink-0"
                style={{ background: STATUS_COLORS.unmodified }}
              />
              <span style={{ color: "var(--theme-fg-faint)" }}>
                {statusCounts.get("unmodified")} unmodified
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex gap-4 text-[11px]" style={{ color: "var(--theme-fg-muted)" }}>
        <div>
          <FunctionIcon size={12} className="inline mr-1" />
          {totalExports} exports
        </div>
        <div>{totalImports} imports</div>
      </div>
    </div>
  );
}

function ActionButton({
  icon,
  label,
  onClick,
  active,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1 text-[11px] px-2 py-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
      style={{
        background: active ? "var(--theme-accent)" : "var(--theme-bg-surface)",
        color: active ? "var(--theme-bg)" : "var(--theme-fg-muted)",
        border: "1px solid var(--theme-border)",
      }}
    >
      {icon}
      {label}
    </button>
  );
}
