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
  callGraphAtom,
  callgraphDirectoryAtom,
  callgraphErrorAtom,
  callgraphLoadingAtom,
  filteredNodeIdsAtom,
  selectedNodeIdsAtom,
  callgraphSearchQueryAtom,
  searchModeAtom,
  claudeSearchLoadingAtom,
  claudeSearchErrorAtom,
  runClaudeSearchAtom,
  clearClaudeSearchAtom,
  layoutModeAtom,
  exclusiveRootAtom,
  callgraphSidebarVisibleAtom,
  selectNodeAtom,
  selectNodesAtom,
  clearSelectionAtom,
  buildCallGraphAtom,
  clearExclusiveViewAtom,
} from "../../stores/callgraphStore";
import { buildTypeColorMap, resolveNodeColor } from "../../services/vizGraph";
import { VizNode, type VizNodeData } from "./VisualizeNode";
import { CallgraphSidebar } from "./CallgraphSidebar";
import {
  MagnifyingGlass,
  ArrowsClockwise,
  TreeStructure,
  Graph,
  Sidebar,
  Sparkle,
  CircleNotch,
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
  const [graph] = useAtom(callGraphAtom);
  const [directory] = useAtom(callgraphDirectoryAtom);
  const [error] = useAtom(callgraphErrorAtom);
  const [loading] = useAtom(callgraphLoadingAtom);
  const [filteredIds] = useAtom(filteredNodeIdsAtom);
  const [selectedIds] = useAtom(selectedNodeIdsAtom);
  const [searchQuery, setSearchQuery] = useAtom(callgraphSearchQueryAtom);
  const [searchMode, setSearchMode] = useAtom(searchModeAtom);
  const [claudeLoading] = useAtom(claudeSearchLoadingAtom);
  const [claudeError] = useAtom(claudeSearchErrorAtom);
  const [, runClaudeSearch] = useAtom(runClaudeSearchAtom);
  const [, clearClaudeSearch] = useAtom(clearClaudeSearchAtom);
  const [layoutMode, setLayoutMode] = useAtom(layoutModeAtom);
  const [exclusiveRoot] = useAtom(exclusiveRootAtom);
  const [sidebarVisible, setSidebarVisible] = useAtom(callgraphSidebarVisibleAtom);
  const [, selectNode] = useAtom(selectNodeAtom);
  const [, selectNodes] = useAtom(selectNodesAtom);
  const [, clearSelection] = useAtom(clearSelectionAtom);
  const [, buildCallGraph] = useAtom(buildCallGraphAtom);
  const [, clearExclusive] = useAtom(clearExclusiveViewAtom);

  const { fitView } = useReactFlow();

  const [nodes, setNodes, onNodesChange] = useNodesState([] as Node[]);
  const [edges, setEdges] = useState<Edge[]>([]);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const [localSearch, setLocalSearch] = useState(searchQuery);

  const handleSearchSubmit = useCallback(() => {
    if (searchMode === "claude") runClaudeSearch(localSearch);
    else setSearchQuery(localSearch);
  }, [searchMode, localSearch, setSearchQuery, runClaudeSearch]);

  const handleSearchClear = useCallback(() => {
    setLocalSearch("");
    setSearchQuery("");
    clearClaudeSearch();
  }, [setSearchQuery, clearClaudeSearch]);

  const toggleSearchMode = useCallback(() => {
    setSearchMode(searchMode === "claude" ? "filter" : "claude");
    clearClaudeSearch();
  }, [searchMode, setSearchMode, clearClaudeSearch]);

  const handleRebuild = useCallback(() => {
    if (directory) buildCallGraph(directory);
  }, [directory, buildCallGraph]);

  const { baseNodes, baseEdges } = useMemo(() => {
    if (!graph) return { baseNodes: [], baseEdges: [] };

    const typeColors = buildTypeColorMap(graph);
    const bn: Node[] = [];
    const hasFilter = filteredIds.size < graph.nodes.size;
    for (const [id, node] of graph.nodes) {
      if (hasFilter && !filteredIds.has(id)) continue;
      const adj = graph.adjacency.get(id);
      const data: VizNodeData = {
        label: node.label,
        type: node.type,
        description: node.description,
        color: resolveNodeColor(node, typeColors),
        outgoingCount: adj?.outgoing.length ?? 0,
        incomingCount: adj?.incoming.length ?? 0,
        isSelected: false,
        isDimmed: false,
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
  }, [graph, filteredIds]);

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

  return (
    <div className="flex-1 flex h-full" style={{ background: "var(--theme-bg)" }}>
      <div className="flex-1 flex flex-col min-w-0">
        {/* Toolbar */}
        <div
          className="flex items-center gap-2 px-3 py-1.5 flex-shrink-0"
          style={{ borderBottom: "1px solid var(--theme-border)" }}
        >
          <button
            onClick={toggleSearchMode}
            className="flex items-center gap-1 text-[11px] px-2 py-1 rounded cursor-pointer flex-shrink-0 transition-colors"
            style={{
              background: searchMode === "claude" ? "var(--theme-accent)" : "var(--theme-bg-surface)",
              color: searchMode === "claude" ? "var(--theme-bg)" : "var(--theme-fg-muted)",
              border: "1px solid var(--theme-border)",
            }}
            title={searchMode === "claude" ? "Claude search (click for plain filter)" : "Plain filter (click for Claude search)"}
          >
            {searchMode === "claude" ? <Sparkle size={12} weight="fill" /> : <MagnifyingGlass size={12} />}
            {searchMode === "claude" ? "Claude" : "Filter"}
          </button>

          <div
            className="flex items-center gap-1 flex-1 px-2 py-1 rounded"
            style={{ background: "var(--theme-bg-input)", maxWidth: 340 }}
          >
            {claudeLoading ? (
              <CircleNotch size={12} className="animate-spin" style={{ color: "var(--theme-accent)" }} />
            ) : (
              <MagnifyingGlass size={12} style={{ color: "var(--theme-fg-faint)" }} />
            )}
            <input
              ref={searchInputRef}
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSearchSubmit();
              }}
              placeholder={
                searchMode === "claude"
                  ? "Ask Claude to find files & functions (Enter)…"
                  : "Filter files, functions, components (Enter to apply)…"
              }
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

          {claudeError && (
            <span className="text-[10px] flex-shrink-0" style={{ color: "var(--theme-gutter-deleted)" }}>
              {claudeError}
            </span>
          )}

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
            <span className="text-[10px] mr-2" style={{ color: "var(--theme-fg-faint)" }}>
              {visibleNodes === totalNodes
                ? `${totalNodes} files`
                : `${visibleNodes} / ${totalNodes} files`}
            </span>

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
          {graph && graph.nodes.size > 0 ? (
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
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-6 text-center">
              <Graph size={28} style={{ color: "var(--theme-fg-faint)" }} />
              {loading ? (
                <div className="text-sm" style={{ color: "var(--theme-fg-muted)" }}>
                  Building call graph… {loading.total > 0 ? `${loading.current} / ${loading.total}` : ""}
                </div>
              ) : (
                <>
                  <div className="text-sm" style={{ color: "var(--theme-fg-muted)" }}>
                    {error ?? "No call graph yet."}
                  </div>
                  <button
                    onClick={handleRebuild}
                    className="text-[11px] mt-1 px-2 py-1 rounded cursor-pointer"
                    style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg-muted)", border: "1px solid var(--theme-border)" }}
                  >
                    Build now
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {sidebarVisible && <CallgraphSidebar />}
    </div>
  );
}
