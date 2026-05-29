import { useRef, useCallback, useEffect, useMemo, useState } from "react";
import { useAtom } from "jotai";
import {
  selectedNodesDataAtom,
  vizGraphAtom,
  visualizeSidebarWidthAtom,
  visualizeSidebarVisibleAtom,
  visualizeDirectoryAtom,
  loadVisualizeDirectoryAtom,
  visualizeFileListAtom,
  visualizeSelectedFileAtom,
  loadVisualizeFileAtom,
  visualizeUseRecentAtom,
  setUseRecentAtom,
  visualizeErrorAtom,
  setExclusiveViewAtom,
  clearExclusiveViewAtom,
  exclusiveRootAtom,
  depthFilterAtom,
  type DepthFilter,
} from "../../stores/visualizeStore";
import {
  buildTypeColorMap,
  resolveNodeColor,
  hexAlpha,
  type VizGraph,
  type VizNode,
} from "../../services/vizGraph";
import {
  X,
  Eye,
  Copy,
  FunnelSimple,
  FolderOpen,
  Clock,
  ArrowRight,
  ArrowLeft,
  FileCode,
  WarningCircle,
} from "@phosphor-icons/react";

export function VisualizeSidebar() {
  const [graph] = useAtom(vizGraphAtom);
  const [selectedNodes] = useAtom(selectedNodesDataAtom);
  const [sidebarWidth, setSidebarWidth] = useAtom(visualizeSidebarWidthAtom);
  const [, closeSidebar] = useAtom(visualizeSidebarVisibleAtom);
  const [, setExclusive] = useAtom(setExclusiveViewAtom);
  const [, clearExclusive] = useAtom(clearExclusiveViewAtom);
  const [exclusiveRoot] = useAtom(exclusiveRootAtom);
  const [depthFilter, setDepthFilter] = useAtom(depthFilterAtom);
  const resizeRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const typeColors = useMemo(
    () => (graph ? buildTypeColorMap(graph) : new Map<string, string>()),
    [graph],
  );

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

  const handleCopy = useCallback((text: string) => {
    navigator.clipboard.writeText(text);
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

  const hasSelection = selectedNodes.length > 0;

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
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        <div
          className="flex items-center justify-between px-3 py-2 flex-shrink-0"
          style={{ borderBottom: "1px solid var(--theme-border)" }}
        >
          <span className="text-xs font-medium" style={{ color: "var(--theme-fg)" }}>
            Visualize
          </span>
          <button
            onClick={() => closeSidebar(false)}
            className="p-0.5 cursor-pointer hover:bg-[var(--theme-bg-hover)]"
            style={{ color: "var(--theme-fg-muted)", borderRadius: 4 }}
            title="Hide sidebar"
          >
            <X size={14} />
          </button>
        </div>

        <FilePicker />

        {hasSelection && graph && (
          <>
            <div
              className="flex-shrink-0"
              style={{ borderTop: "1px solid var(--theme-border)" }}
            />
            <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2">
              {selectedNodes.length === 1 ? (
                <SingleNodeDetails
                  node={selectedNodes[0]}
                  graph={graph}
                  typeColors={typeColors}
                  onCopy={handleCopy}
                  onSetExclusive={handleSetExclusive}
                  isExclusive={exclusiveRoot === selectedNodes[0].id}
                  depthFilter={depthFilter}
                  onSetDepth={setDepthFilter}
                />
              ) : (
                <MultiNodeSummary nodes={selectedNodes} typeColors={typeColors} />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function FilePicker() {
  const [directory] = useAtom(visualizeDirectoryAtom);
  const [, loadDirectory] = useAtom(loadVisualizeDirectoryAtom);
  const [fileList] = useAtom(visualizeFileListAtom);
  const [selectedFile] = useAtom(visualizeSelectedFileAtom);
  const [, loadFile] = useAtom(loadVisualizeFileAtom);
  const [useRecent] = useAtom(visualizeUseRecentAtom);
  const [, setUseRecent] = useAtom(setUseRecentAtom);
  const [error] = useAtom(visualizeErrorAtom);

  const [dirInput, setDirInput] = useState(directory);
  useEffect(() => {
    setDirInput(directory);
  }, [directory]);

  const handleBrowse = useCallback(async () => {
    const picked = await window.dialog.openDirectory(directory || undefined);
    if (picked) loadDirectory(picked);
  }, [directory, loadDirectory]);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="px-3 py-2 flex flex-col gap-2 flex-shrink-0">
        <div>
          <div className="text-[10px] font-medium mb-1" style={{ color: "var(--theme-fg-muted)" }}>
            Directory
          </div>
          <div className="flex items-center gap-1">
            <div
              className="flex items-center gap-1 px-2 py-1 rounded flex-1 min-w-0"
              style={{ background: "var(--theme-bg-input)" }}
            >
              <FolderOpen size={12} style={{ color: "var(--theme-fg-faint)" }} className="flex-shrink-0" />
              <input
                type="text"
                value={dirInput}
                onChange={(e) => setDirInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") loadDirectory(dirInput.trim());
                }}
                placeholder="Path to a directory, Enter to load…"
                spellCheck={false}
                className="flex-1 bg-transparent text-[11px] outline-none min-w-0"
                style={{ color: "var(--theme-fg)" }}
              />
            </div>
            <button
              onClick={handleBrowse}
              className="text-[11px] px-2 py-1 rounded cursor-pointer flex-shrink-0 transition-colors hover:bg-[var(--theme-bg-hover)]"
              style={{
                background: "var(--theme-bg-surface)",
                color: "var(--theme-fg-muted)",
                border: "1px solid var(--theme-border)",
              }}
              title="Browse for a folder"
            >
              Browse
            </button>
          </div>
        </div>

        <button
          onClick={() => setUseRecent(!useRecent)}
          className="flex items-center gap-1 text-[11px] px-2 py-1 rounded cursor-pointer transition-colors self-start"
          style={{
            background: useRecent ? "var(--theme-accent)" : "var(--theme-bg-surface)",
            color: useRecent ? "var(--theme-bg)" : "var(--theme-fg-muted)",
            border: "1px solid var(--theme-border)",
          }}
          title="Auto-select the most recently created file"
        >
          <Clock size={12} />
          Use recent
        </button>

        {error && (
          <div
            className="flex items-start gap-1 text-[10px] px-2 py-1 rounded"
            style={{ background: "var(--theme-bg-surface)", color: "var(--theme-gutter-deleted)" }}
          >
            <WarningCircle size={12} className="flex-shrink-0 mt-0.5" />
            <span className="break-words min-w-0">{error}</span>
          </div>
        )}
      </div>

      <div
        className="text-[10px] font-medium px-3 pb-1 flex-shrink-0"
        style={{ color: "var(--theme-fg-muted)" }}
      >
        Files ({fileList.length})
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-2">
        {fileList.length === 0 ? (
          <div className="text-[11px] px-1 py-1" style={{ color: "var(--theme-fg-faint)" }}>
            No .json files in this directory.
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            {fileList.map((file, i) => {
              const isSelected = file.path === selectedFile;
              return (
                <button
                  key={file.path}
                  onClick={() => loadFile(file.path)}
                  className="flex items-center gap-1.5 text-[11px] px-2 py-1 rounded cursor-pointer text-left"
                  style={{
                    background: isSelected ? "var(--theme-bg-surface)" : "transparent",
                    color: isSelected ? "var(--theme-fg)" : "var(--theme-fg-muted)",
                    border: `1px solid ${isSelected ? "var(--theme-border)" : "transparent"}`,
                  }}
                >
                  <FileCode size={12} className="flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }} />
                  <span className="truncate flex-1">{file.name}</span>
                  {i === 0 && (
                    <span
                      className="text-[9px] px-1 rounded flex-shrink-0"
                      style={{ background: "var(--theme-bg)", color: "var(--theme-accent)" }}
                    >
                      recent
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function TypeBadge({
  type,
  color,
}: {
  type: string;
  color: string;
}) {
  const bg = hexAlpha(color, 0.15) ?? "var(--theme-bg-surface)";
  return (
    <span
      className="text-[9px] font-bold px-1 rounded flex-shrink-0 uppercase"
      style={{ background: bg, color }}
    >
      {type}
    </span>
  );
}

function edgeLabel(graph: VizGraph, source: string, target: string): string | undefined {
  return graph.edges.find((e) => e.source === source && e.target === target)?.label;
}

function SingleNodeDetails({
  node,
  graph,
  typeColors,
  onCopy,
  onSetExclusive,
  isExclusive,
  depthFilter,
  onSetDepth,
}: {
  node: VizNode;
  graph: VizGraph;
  typeColors: Map<string, string>;
  onCopy: (text: string) => void;
  onSetExclusive: (nodeId: string) => void;
  isExclusive: boolean;
  depthFilter: DepthFilter;
  onSetDepth: (d: DepthFilter) => void;
}) {
  const color = resolveNodeColor(node, typeColors);
  const adj = graph.adjacency.get(node.id);
  const outgoing = adj?.outgoing ?? [];
  const incoming = adj?.incoming ?? [];
  const details = node.details ? Object.entries(node.details) : [];

  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="flex items-center gap-1.5">
          <TypeBadge type={node.type} color={color} />
          <span className="text-sm font-medium truncate" style={{ color: "var(--theme-fg)" }}>
            {node.label}
          </span>
        </div>
        <div className="text-[11px] mt-0.5 truncate" style={{ color: "var(--theme-fg-faint)" }}>
          {node.id}
        </div>
        {node.description && (
          <div className="text-[11px] mt-1" style={{ color: "var(--theme-fg-muted)" }}>
            {node.description}
          </div>
        )}
      </div>

      <div className="flex gap-1 flex-wrap">
        <ActionButton
          icon={<Eye size={12} />}
          label={isExclusive ? "Clear Focus" : "Focus"}
          onClick={() => onSetExclusive(node.id)}
          active={isExclusive}
        />
        <ActionButton icon={<Copy size={12} />} label="Copy ID" onClick={() => onCopy(node.id)} />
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

      {details.length > 0 && (
        <div>
          <div className="text-[11px] font-medium mb-1" style={{ color: "var(--theme-fg-muted)" }}>
            Details
          </div>
          <div className="flex flex-col gap-0.5">
            {details.map(([key, value]) => (
              <div key={key} className="flex items-start gap-2 text-[11px] py-0.5">
                <span className="flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }}>
                  {key}
                </span>
                <span className="ml-auto text-right break-words min-w-0" style={{ color: "var(--theme-fg)" }}>
                  {String(value)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {outgoing.length > 0 && (
        <ConnectionList
          title={`Outgoing (${outgoing.length})`}
          icon={<ArrowRight size={11} />}
          ids={outgoing}
          graph={graph}
          labelFor={(id) => edgeLabel(graph, node.id, id)}
        />
      )}

      {incoming.length > 0 && (
        <ConnectionList
          title={`Incoming (${incoming.length})`}
          icon={<ArrowLeft size={11} />}
          ids={incoming}
          graph={graph}
          labelFor={(id) => edgeLabel(graph, id, node.id)}
        />
      )}
    </div>
  );
}

function ConnectionList({
  title,
  icon,
  ids,
  graph,
  labelFor,
}: {
  title: string;
  icon: React.ReactNode;
  ids: string[];
  graph: VizGraph;
  labelFor: (id: string) => string | undefined;
}) {
  return (
    <div>
      <div className="flex items-center gap-1 text-[11px] font-medium mb-1" style={{ color: "var(--theme-fg-muted)" }}>
        {icon}
        {title}
      </div>
      <div className="flex flex-col gap-0.5">
        {ids.map((id) => {
          const neighbor = graph.nodes.get(id);
          const label = labelFor(id);
          return (
            <div key={id} className="flex items-center gap-1.5 text-[11px] py-0.5 px-1 rounded">
              <span className="truncate" style={{ color: "var(--theme-fg)" }}>
                {neighbor?.label ?? id}
              </span>
              {label && (
                <span className="ml-auto flex-shrink-0 truncate" style={{ color: "var(--theme-fg-faint)" }}>
                  {label}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MultiNodeSummary({
  nodes,
  typeColors,
}: {
  nodes: VizNode[];
  typeColors: Map<string, string>;
}) {
  const typeCounts = new Map<string, number>();
  for (const node of nodes) {
    typeCounts.set(node.type, (typeCounts.get(node.type) || 0) + 1);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="text-sm" style={{ color: "var(--theme-fg)" }}>
        {nodes.length} nodes selected
      </div>

      <div>
        <div className="text-[11px] font-medium mb-1" style={{ color: "var(--theme-fg-muted)" }}>
          By type
        </div>
        <div className="flex flex-col gap-0.5">
          {[...typeCounts.entries()].map(([type, count]) => {
            const color = typeColors.get(type) || "var(--theme-fg-faint)";
            return (
              <div key={type} className="flex items-center gap-1.5 text-[11px]">
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: color }} />
                <span style={{ color: "var(--theme-fg)" }}>{type}</span>
                <span style={{ color: "var(--theme-fg-faint)" }}>({count})</span>
              </div>
            );
          })}
        </div>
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
