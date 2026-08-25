import { useMemo, useCallback, useEffect, useRef, useState } from "react";
import { useAtom } from "jotai";
import {
  ReactFlow,
  MiniMap,
  Controls,
  Background,
  BackgroundVariant,
  SelectionMode,
  useNodesState,
  useReactFlow,
  ReactFlowProvider,
  MarkerType,
  type Node,
  type Edge,
  type OnSelectionChangeParams,
  type NodeMouseHandler,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { computeHierarchicalLayout, computeForceLayout } from "../../services/graphLayout";
import {
  displayGraphAtom,
  callgraphDirectoryAtom,
  callgraphErrorAtom,
  callgraphLoadingAtom,
  filteredNodeIdsAtom,
  selectedNodeIdsAtom,
  callgraphSearchQueryAtom,
  layoutModeAtom,
  exclusiveRootAtom,
  depthFilterAtom,
  connectedSessionAtom,
  focusSetAtom,
  callgraphSidebarVisibleAtom,
  selectNodeAtom,
  selectNodesAtom,
  clearSelectionAtom,
  buildCallGraphAtom,
  clearExclusiveViewAtom,
  disconnectCallgraphAtom,
  type DepthFilter,
  type ClaudeSessionRef,
} from "../../stores/callgraphStore";
import { settingsAtom } from "../../stores/directoryStore";
import { buildTypeColorMap, resolveNodeColor } from "../../services/vizGraph";
import { VizNode, type VizNodeData } from "./VisualizeNode";
import { CallgraphSidebar } from "./CallgraphSidebar";
import {
  MagnifyingGlass,
  ArrowsClockwise,
  TreeStructure,
  Graph,
  Sidebar,
  X,
} from "@phosphor-icons/react";
import "./VisualizeTab.css";

const nodeTypes = { vizNode: VizNode };

export function CallgraphTab() {
  return (
    <ReactFlowProvider>
      <CallgraphTabInner />
    </ReactFlowProvider>
  );
}

function CallgraphTabInner() {
  const [graph] = useAtom(displayGraphAtom);
  const [settings] = useAtom(settingsAtom);
  const [directory] = useAtom(callgraphDirectoryAtom);
  const [error] = useAtom(callgraphErrorAtom);
  const [loading] = useAtom(callgraphLoadingAtom);
  const [filteredIds] = useAtom(filteredNodeIdsAtom);
  const [selectedIds] = useAtom(selectedNodeIdsAtom);
  const [searchQuery, setSearchQuery] = useAtom(callgraphSearchQueryAtom);
  const [layoutMode, setLayoutMode] = useAtom(layoutModeAtom);
  const [exclusiveRoot] = useAtom(exclusiveRootAtom);
  const [depth, setDepth] = useAtom(depthFilterAtom);
  const [connected, setConnected] = useAtom(connectedSessionAtom);
  const [focusSet] = useAtom(focusSetAtom);
  const [sidebarVisible, setSidebarVisible] = useAtom(callgraphSidebarVisibleAtom);
  const [, selectNode] = useAtom(selectNodeAtom);
  const [, selectNodes] = useAtom(selectNodesAtom);
  const [, clearSelection] = useAtom(clearSelectionAtom);
  const [, buildCallGraph] = useAtom(buildCallGraphAtom);
  const [, clearExclusive] = useAtom(clearExclusiveViewAtom);
  const [, disconnect] = useAtom(disconnectCallgraphAtom);

  const { fitView } = useReactFlow();

  const [nodes, setNodes, onNodesChange] = useNodesState([] as Node[]);
  const [edges, setEdges] = useState<Edge[]>([]);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const [localSearch, setLocalSearch] = useState(searchQuery);

  const [sessions, setSessions] = useState<ClaudeSession[]>([]);

  const refreshSessions = useCallback(() => {
    window.claude.sessions(settings.directory).then(setSessions).catch(() => setSessions([]));
  }, [settings.directory]);

  useEffect(() => {
    if (connected) return;
    refreshSessions();
    const id = setInterval(refreshSessions, 3000);
    return () => clearInterval(id);
  }, [connected, refreshSessions]);

  useEffect(() => {
    if (connected && settings.directory && connected.directory !== settings.directory) {
      disconnect();
    }
  }, [connected, settings.directory, disconnect]);

  const handleSearchSubmit = useCallback(() => {
    setSearchQuery(localSearch);
  }, [localSearch, setSearchQuery]);

  const handleSearchClear = useCallback(() => {
    setLocalSearch("");
    setSearchQuery("");
  }, [setSearchQuery]);

  const handleRebuild = useCallback(() => {
    const dir = directory || settings.directory;
    if (dir) buildCallGraph(dir);
  }, [directory, settings.directory, buildCallGraph]);

  const { baseNodes, baseEdges } = useMemo(() => {
    if (!graph || filteredIds.size === 0) return { baseNodes: [], baseEdges: [] };

    const typeColors = buildTypeColorMap(graph);
    const bn: Node[] = [];
    for (const [id, node] of graph.nodes) {
      if (!filteredIds.has(id)) continue;
      const adj = graph.adjacency.get(id);
      const data: VizNodeData = {
        label: node.label,
        type: node.type,
        description: node.description,
        color: resolveNodeColor(node, typeColors),
        outgoingCount: adj?.outgoing.length ?? 0,
        incomingCount: adj?.incoming.length ?? 0,
        isSelected: false,
        // Only what the session called central stays solid; its neighborhood recedes.
        isDimmed: focusSet.get(id) !== "focus",
      };
      bn.push({ id, type: "vizNode", position: { x: 0, y: 0 }, data });
    }

    const nodeIds = new Set(bn.map((n) => n.id));
    const be: Edge[] = [];
    for (let i = 0; i < graph.edges.length; i++) {
      const e = graph.edges[i];
      if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) continue;
      be.push({
        id: `e-${i}`,
        source: e.source,
        target: e.target,
        type: "default",
        style: {
          stroke: "var(--theme-fg-faint)",
          strokeWidth: 1.5,
          opacity: 0.6,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: "var(--theme-fg-faint)",
          width: 15,
          height: 15,
        },
      });
    }

    return { baseNodes: bn, baseEdges: be };
  }, [graph, filteredIds, focusSet]);

  const layoutRef = useRef<Node[]>([]);

  useEffect(() => {
    if (baseNodes.length === 0) {
      setNodes([]);
      setEdges([]);
      layoutRef.current = [];
      return;
    }

    const layoutFn = layoutMode === "hierarchical" ? computeHierarchicalLayout : computeForceLayout;
    const laid = layoutFn(baseNodes, baseEdges);
    layoutRef.current = laid;
    setNodes(laid);
    setEdges(baseEdges);

    requestAnimationFrame(() => {
      fitView({ padding: 0.2, duration: 300 });
    });
  }, [baseNodes, baseEdges, layoutMode, setNodes, setEdges, fitView]);

  useEffect(() => {
    if (layoutRef.current.length === 0) return;

    setNodes((prev) =>
      prev.map((node) => ({
        ...node,
        data: { ...node.data, isSelected: selectedIds.has(node.id) },
      })),
    );

    setEdges((prev) =>
      prev.map((edge) => {
        const isHighlighted = selectedIds.has(edge.source) || selectedIds.has(edge.target);
        return {
          ...edge,
          style: {
            stroke: isHighlighted ? "var(--theme-accent)" : "var(--theme-fg-faint)",
            strokeWidth: isHighlighted ? 2 : 1.5,
            opacity: isHighlighted ? 1 : 0.6,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: isHighlighted ? "var(--theme-accent)" : "var(--theme-fg-faint)",
            width: 15,
            height: 15,
          },
        };
      }),
    );
  }, [selectedIds, setNodes, setEdges]);

  const onNodeClick: NodeMouseHandler = useCallback(
    (_event, node) => {
      const additive = _event.metaKey || _event.ctrlKey;
      selectNode({ nodeId: node.id, additive });
    },
    [selectNode],
  );

  const onSelectionChange = useCallback(
    (params: OnSelectionChangeParams) => {
      const nodeIds = params.nodes.map((n) => n.id);
      if (nodeIds.length > 0) {
        selectNodes(nodeIds);
      }
    },
    [selectNodes],
  );

  const onPaneClick = useCallback(() => {
    clearSelection();
  }, [clearSelection]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (exclusiveRoot) {
          clearExclusive();
        } else {
          clearSelection();
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [clearSelection, clearExclusive, exclusiveRoot]);

  const totalNodes = graph?.nodes.size ?? 0;
  const visibleNodes = filteredIds.size;
  const hasGraph = baseNodes.length > 0;

  return (
    <div className="flex-1 flex h-full" data-hint-group="graph" style={{ background: "var(--theme-bg)" }}>
      <div className="flex-1 flex flex-col min-w-0">
        {/* Toolbar */}
        <div
          className="flex items-center gap-2 px-3 py-1.5 flex-shrink-0"
          style={{ borderBottom: "1px solid var(--theme-border)" }}
        >
          <SessionSelect
            sessions={sessions}
            connected={connected}
            onConnect={setConnected}
            onRefresh={refreshSessions}
          />

          <div
            className="flex items-center gap-1 flex-1 px-2 py-1 rounded"
            style={{ background: "var(--theme-bg-input)", maxWidth: 280 }}
          >
            <MagnifyingGlass size={12} style={{ color: "var(--theme-fg-faint)" }} />
            <input
              ref={searchInputRef}
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSearchSubmit();
              }}
              placeholder="Search files, functions, components (Enter)…"
              className="flex-1 bg-transparent text-xs outline-none"
              style={{ color: "var(--theme-fg)" }}
            />
            {localSearch && (
              <button
                onClick={handleSearchClear}
                className="cursor-pointer"
                style={{ color: "var(--theme-fg-faint)" }}
              >
                <X size={10} />
              </button>
            )}
          </div>

          {exclusiveRoot && (
            <button
              onClick={() => clearExclusive()}
              className="flex items-center gap-1 text-[11px] px-2 py-1 rounded cursor-pointer"
              style={{
                background: "var(--theme-accent)",
                color: "var(--theme-bg)",
                border: "1px solid var(--theme-accent)",
              }}
            >
              <X size={10} />
              Clear Focus
            </button>
          )}

          <div className="ml-auto flex items-center gap-1">
            <span className="text-[10px] mr-1" style={{ color: "var(--theme-fg-faint)" }}>
              {visibleNodes === 0 ? `${totalNodes} files` : `${visibleNodes} / ${totalNodes} files`}
            </span>

            <select
              value={String(depth)}
              onChange={(e) =>
                setDepth(e.target.value === "all" ? "all" : (Number(e.target.value) as DepthFilter))
              }
              className="text-[10px] px-1 py-0.5 rounded cursor-pointer outline-none"
              style={{
                background: "var(--theme-bg-input)",
                color: "var(--theme-fg-muted)",
                border: "1px solid var(--theme-border)",
              }}
              title="How far to expand around focused files"
            >
              <option value="1">depth 1</option>
              <option value="2">depth 2</option>
              <option value="3">depth 3</option>
              <option value="all">depth all</option>
            </select>

            <button
              onClick={() => setLayoutMode("hierarchical")}
              className="p-1 rounded cursor-pointer transition-colors"
              style={{
                background: layoutMode === "hierarchical" ? "var(--theme-bg-surface)" : "transparent",
                color: layoutMode === "hierarchical" ? "var(--theme-accent)" : "var(--theme-fg-faint)",
              }}
              title="Hierarchical layout"
            >
              <TreeStructure size={14} />
            </button>
            <button
              onClick={() => setLayoutMode("force-directed")}
              className="p-1 rounded cursor-pointer transition-colors"
              style={{
                background: layoutMode === "force-directed" ? "var(--theme-bg-surface)" : "transparent",
                color: layoutMode === "force-directed" ? "var(--theme-accent)" : "var(--theme-fg-faint)",
              }}
              title="Force-directed layout"
            >
              <Graph size={14} />
            </button>

            <button
              onClick={handleRebuild}
              className="p-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
              style={{ color: "var(--theme-fg-faint)" }}
              title="Rebuild call graph"
            >
              <ArrowsClockwise size={14} />
            </button>

            <button
              onClick={() => setSidebarVisible(!sidebarVisible)}
              className="p-1 rounded cursor-pointer transition-colors"
              style={{
                background: sidebarVisible ? "var(--theme-bg-surface)" : "transparent",
                color: sidebarVisible ? "var(--theme-accent)" : "var(--theme-fg-faint)",
              }}
              title="Toggle sidebar"
            >
              <Sidebar size={14} />
            </button>
          </div>
        </div>

        {/* ReactFlow Canvas */}
        <div className="flex-1 visualize-flow relative">
          {hasGraph ? (
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onNodeClick={onNodeClick}
              onSelectionChange={onSelectionChange}
              onPaneClick={onPaneClick}
              nodesConnectable={false}
              edgesFocusable={false}
              edgesReconnectable={false}
              deleteKeyCode={null}
              selectionMode={SelectionMode.Partial}
              selectionOnDrag
              multiSelectionKeyCode="Meta"
              fitView
              fitViewOptions={{ padding: 0.2 }}
              minZoom={0.1}
              maxZoom={2}
              proOptions={{ hideAttribution: true }}
            >
              <MiniMap
                nodeStrokeWidth={3}
                style={{
                  backgroundColor: "var(--theme-bg-surface)",
                }}
              />
              <Controls />
              <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--theme-border-subtle)" />
            </ReactFlow>
          ) : (
            <EmptyState
              connected={connected}
              sessionCount={sessions.length}
              loading={loading}
              error={error}
            />
          )}
        </div>
      </div>

      {sidebarVisible && <CallgraphSidebar />}
    </div>
  );
}

function SessionSelect({
  sessions,
  connected,
  onConnect,
  onRefresh,
}: {
  sessions: ClaudeSession[];
  connected: ClaudeSessionRef | null;
  onConnect: (s: ClaudeSessionRef) => void;
  onRefresh: () => void;
}) {
  if (connected) {
    return (
      <div
        className="flex items-center gap-1.5 text-[11px] px-2 py-1 rounded flex-shrink-0"
        style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg-muted)", maxWidth: 260 }}
        title={connected.label ?? connected.sessionId}
      >
        <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: "var(--theme-accent)" }} />
        <span className="truncate">{connected.label ?? `pid ${connected.pid}`}</span>
      </div>
    );
  }

  return (
    <select
      value=""
      onFocus={onRefresh}
      onChange={(e) => {
        const s = sessions.find((x) => String(x.pid) === e.target.value);
        if (s) onConnect({ pid: s.pid, sessionId: s.sessionId, label: s.label, directory: s.cwd });
      }}
      className="text-[11px] px-2 py-1 rounded cursor-pointer outline-none flex-shrink-0"
      style={{
        background: "var(--theme-bg-input)",
        color: "var(--theme-fg)",
        border: "1px solid var(--theme-border)",
        maxWidth: 260,
      }}
    >
      <option value="">
        {sessions.length === 0 ? "No Claude sessions here" : "Connect a Claude session…"}
      </option>
      {sessions.map((s) => (
        <option key={s.pid} value={String(s.pid)}>
          {s.label ?? `pid ${s.pid}`}
        </option>
      ))}
    </select>
  );
}

function EmptyState({
  connected,
  sessionCount,
  loading,
  error,
}: {
  connected: ClaudeSessionRef | null;
  sessionCount: number;
  loading: { current: number; total: number } | null;
  error: string | null;
}) {
  let message: string;
  if (loading) {
    message = `Building call graph… ${loading.total > 0 ? `${loading.current} / ${loading.total}` : ""}`;
  } else if (error) {
    message = error;
  } else if (!connected) {
    message =
      sessionCount === 0
        ? "No Claude session is running in this directory. Start one, then connect it."
        : "Connect a Claude session to see the files it's working on.";
  } else {
    message = `Waiting on ${connected.label ?? `pid ${connected.pid}`} — the graph fills in when it reports the files it's working on.`;
  }

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-6 text-center">
      <Graph size={28} style={{ color: "var(--theme-fg-faint)" }} />
      <div className="text-sm max-w-md" style={{ color: "var(--theme-fg-muted)" }}>
        {message}
      </div>
    </div>
  );
}
