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
import dagre from "dagre";
import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCenter,
  forceCollide,
  type SimulationNodeDatum,
  type SimulationLinkDatum,
} from "d3-force";
import {
  importGraphAtom,
  visualizeLoadingAtom,
  visualizeErrorAtom,
  visualizeProgressAtom,
  filteredNodeIdsAtom,
  selectedNodeIdsAtom,
  visualizeSearchQueryAtom,
  showOnlyChangedAtom,
  layoutModeAtom,
  exclusiveRootAtom,
  visualizeSidebarVisibleAtom,
  selectNodeAtom,
  selectNodesAtom,
  clearSelectionAtom,
  loadImportGraphAtom,
  clearExclusiveViewAtom,
} from "../../stores/visualizeStore";
import { FileNode, type FileNodeData } from "./VisualizeNode";
import { VisualizeSidebar } from "./VisualizeSidebar";
import {
  MagnifyingGlass,
  ArrowsClockwise,
  TreeStructure,
  Graph,
  GitDiff,
  X,
} from "@phosphor-icons/react";
import "./VisualizeTab.css";

const nodeTypes = { fileNode: FileNode };

const NODE_WIDTH = 200;
const NODE_HEIGHT = 60;

function computeHierarchicalLayout(nodes: Node[], edges: Edge[]): Node[] {
  const g = new dagre.graphlib.Graph({ compound: true });
  g.setGraph({
    rankdir: "TB",
    nodesep: 15,
    ranksep: 50,
    marginx: 20,
    marginy: 20,
    ranker: "tight-tree",
  });
  g.setDefaultEdgeLabel(() => ({}));

  const connectedNodes = new Set<string>();
  for (const edge of edges) {
    connectedNodes.add(edge.source);
    connectedNodes.add(edge.target);
  }

  for (const node of nodes) {
    g.setNode(node.id, { width: NODE_WIDTH + 10, height: NODE_HEIGHT });
  }
  for (const edge of edges) {
    g.setEdge(edge.source, edge.target);
  }

  dagre.layout(g);

  // Compact orphan nodes (no edges) into a grid below the main graph
  const positioned: Node[] = [];
  const orphans: Node[] = [];
  let maxY = 0;

  for (const node of nodes) {
    const pos = g.node(node.id);
    if (!pos) { orphans.push(node); continue; }

    if (connectedNodes.has(node.id)) {
      const y = pos.y - NODE_HEIGHT / 2;
      if (y + NODE_HEIGHT > maxY) maxY = y + NODE_HEIGHT;
      positioned.push({
        ...node,
        position: { x: pos.x - NODE_WIDTH / 2, y },
      });
    } else {
      orphans.push(node);
    }
  }

  if (orphans.length > 0) {
    const cols = Math.max(4, Math.ceil(Math.sqrt(orphans.length)));
    const startY = maxY + 80;
    for (let i = 0; i < orphans.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      positioned.push({
        ...orphans[i],
        position: {
          x: col * (NODE_WIDTH + 15),
          y: startY + row * (NODE_HEIGHT + 20),
        },
      });
    }
  }

  return positioned;
}

type ForceNode = SimulationNodeDatum & { id: string };
type ForceLink = SimulationLinkDatum<ForceNode>;

function computeForceLayout(nodes: Node[], edges: Edge[]): Node[] {
  const spread = Math.sqrt(nodes.length) * 80;
  const simNodes: ForceNode[] = nodes.map((n, i) => ({
    id: n.id,
    x: Math.cos(i * 2.399) * spread * Math.sqrt(i + 1) / Math.sqrt(nodes.length),
    y: Math.sin(i * 2.399) * spread * Math.sqrt(i + 1) / Math.sqrt(nodes.length),
  }));
  const simLinks: ForceLink[] = edges.map((e) => ({ source: e.source, target: e.target }));

  const simulation = forceSimulation(simNodes)
    .force("link", forceLink<ForceNode, ForceLink>(simLinks).id((d) => d.id).distance(180))
    .force("charge", forceManyBody().strength(-500))
    .force("center", forceCenter(0, 0))
    .force("collide", forceCollide(NODE_WIDTH / 2 + 20))
    .stop();

  for (let i = 0; i < 300; i++) simulation.tick();

  const posMap = new Map<string, { x: number; y: number }>();
  for (const sn of simNodes) {
    posMap.set(sn.id, { x: sn.x ?? 0, y: sn.y ?? 0 });
  }

  return nodes.map((node) => {
    const pos = posMap.get(node.id);
    return {
      ...node,
      position: pos ? { x: pos.x - NODE_WIDTH / 2, y: pos.y - NODE_HEIGHT / 2 } : node.position,
    };
  });
}

export function VisualizeTab() {
  return (
    <ReactFlowProvider>
      <VisualizeTabInner />
    </ReactFlowProvider>
  );
}

function VisualizeTabInner() {
  const [graph] = useAtom(importGraphAtom);
  const [loading] = useAtom(visualizeLoadingAtom);
  const [error] = useAtom(visualizeErrorAtom);
  const [progress] = useAtom(visualizeProgressAtom);
  const [filteredIds] = useAtom(filteredNodeIdsAtom);
  const [selectedIds] = useAtom(selectedNodeIdsAtom);
  const [searchQuery, setSearchQuery] = useAtom(visualizeSearchQueryAtom);
  const [changedOnly, setChangedOnly] = useAtom(showOnlyChangedAtom);
  const [layoutMode, setLayoutMode] = useAtom(layoutModeAtom);
  const [exclusiveRoot] = useAtom(exclusiveRootAtom);
  const [sidebarVisible] = useAtom(visualizeSidebarVisibleAtom);
  const [, selectNode] = useAtom(selectNodeAtom);
  const [, selectNodes] = useAtom(selectNodesAtom);
  const [, clearSelection] = useAtom(clearSelectionAtom);
  const [, reloadGraph] = useAtom(loadImportGraphAtom);
  const [, clearExclusive] = useAtom(clearExclusiveViewAtom);

  const { fitView } = useReactFlow();

  const [nodes, setNodes, onNodesChange] = useNodesState([] as Node[]);
  const [edges, setEdges] = useState<Edge[]>([]);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const [localSearch, setLocalSearch] = useState(searchQuery);

  const handleSearchSubmit = useCallback(() => {
    setSearchQuery(localSearch);
  }, [localSearch, setSearchQuery]);

  const handleSearchClear = useCallback(() => {
    setLocalSearch("");
    setSearchQuery("");
  }, [setSearchQuery]);

  const { baseNodes, baseEdges } = useMemo(() => {
    if (!graph) return { baseNodes: [], baseEdges: [] };

    const bn: Node[] = [];
    const hasFilter = filteredIds.size < graph.nodes.size;
    for (const [id, node] of graph.nodes) {
      if (hasFilter && !filteredIds.has(id)) continue;
      const data: FileNodeData = {
        label: node.filePath.split("/").pop() || node.filePath,
        filePath: node.filePath,
        extension: node.extension,
        gitStatus: node.gitStatus,
        exportCount: node.exports.length,
        importCount: node.imports.length,
        isSelected: false,
        isDimmed: false,
      };
      bn.push({ id, type: "fileNode", position: { x: 0, y: 0 }, data });
    }

    const nodeIds = new Set(bn.map((n) => n.id));
    const be: Edge[] = [];
    for (let i = 0; i < graph.edges.length; i++) {
      const e = graph.edges[i];
      if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) continue;
      const isChanged =
        graph.nodes.get(e.source)?.gitStatus !== "unmodified" ||
        graph.nodes.get(e.target)?.gitStatus !== "unmodified";
      be.push({
        id: `e-${i}`,
        source: e.source,
        target: e.target,
        type: "default",
        animated: isChanged,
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

  if (loading) {
    return (
      <div
        className="flex-1 flex flex-col items-center justify-center gap-2"
        style={{ background: "var(--theme-bg)" }}
      >
        <div className="text-sm" style={{ color: "var(--theme-fg-muted)" }}>
          Building import graph...
        </div>
        {progress && (
          <div className="w-48">
            <div
              className="h-1 rounded-full"
              style={{ background: "var(--theme-bg-surface)" }}
            >
              <div
                className="h-1 rounded-full transition-all"
                style={{
                  background: "var(--theme-accent)",
                  width: `${Math.round((progress.current / progress.total) * 100)}%`,
                }}
              />
            </div>
            <div className="text-[10px] text-center mt-1" style={{ color: "var(--theme-fg-faint)" }}>
              {progress.current} / {progress.total} files
            </div>
          </div>
        )}
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="flex-1 flex flex-col items-center justify-center gap-2"
        style={{ background: "var(--theme-bg)" }}
      >
        <div className="text-sm" style={{ color: "var(--theme-gutter-deleted)" }}>
          {error}
        </div>
        <button
          onClick={() => reloadGraph()}
          className="text-xs px-3 py-1 rounded cursor-pointer"
          style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg-muted)" }}
        >
          Retry
        </button>
      </div>
    );
  }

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
          <div
            className="flex items-center gap-1 flex-1 px-2 py-1 rounded"
            style={{ background: "var(--theme-bg-input)", maxWidth: 300 }}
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
              placeholder="Filter files (comma-separated, Enter to apply)..."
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

          <button
            onClick={() => setChangedOnly(!changedOnly)}
            className="flex items-center gap-1 text-[11px] px-2 py-1 rounded cursor-pointer transition-colors"
            style={{
              background: changedOnly ? "var(--theme-accent)" : "var(--theme-bg-surface)",
              color: changedOnly ? "var(--theme-bg)" : "var(--theme-fg-muted)",
              border: "1px solid var(--theme-border)",
            }}
            title="Show only changed files"
          >
            <GitDiff size={12} />
            Changes
          </button>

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
              onClick={() => reloadGraph()}
              className="p-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
              style={{ color: "var(--theme-fg-faint)" }}
              title="Refresh graph"
            >
              <ArrowsClockwise size={14} />
            </button>
          </div>
        </div>

        {/* ReactFlow Canvas */}
        <div className="flex-1 visualize-flow">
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
        </div>
      </div>

      {sidebarVisible && <VisualizeSidebar />}
    </div>
  );
}
