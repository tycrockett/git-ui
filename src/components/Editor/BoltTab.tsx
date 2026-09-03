import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  useStore,
  type Edge,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { ArrowsIn, ArrowsOut, ArrowsClockwise, MagnifyingGlass } from "@phosphor-icons/react";
import "@xyflow/react/dist/style.css";
import "./BoltTab.css";
import { BoltContainer, type ContainerNodeData } from "./BoltContainer";
import { BoltNode, type ComponentNodeData } from "./BoltNode";
import { BoltEdgeView } from "./BoltEdge";
import { BoltSidebar } from "./BoltSidebar";
import { CARD_HEIGHT, CARD_WIDTH, layoutNested } from "../../services/ontology/nest";
import { LIFECYCLE_STATES, type XY } from "../../services/ontology/types";
import { prominence, tierRank, zoomTier, type Tier } from "../../services/ontology/tiers";
import {
  activeSessionAtom,
  changedFilesAtom,
  clearSelectionAtom,
  collapseAllAtom,
  componentChange,
  clearPositionsAtom,
  expandAllAtom,
  filteredIdsAtom,
  focusIdsAtom,
  highlightedIdsAtom,
  isEmptyAtom,
  liveSessionsAtom,
  nodePositionsAtom,
  ontologyAtom,
  ontologyDirectoryAtom,
  ontologyErrorAtom,
  refreshChangedFilesAtom,
  searchQueryAtom,
  selectNodeAtom,
  selectNodesAtom,
  selectedIdsAtom,
  sessionFilterAtom,
  stateFilterAtom,
  toggleExpandedAtom,
  viewAtom,
  viewportAtom,
  zoomTierAtom,
} from "../../stores/ontologyStore";

const nodeTypes = { boltNode: BoltNode, boltContainer: BoltContainer };
const edgeTypes = { boltEdge: BoltEdgeView };

const CARET = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
const SESSION_POLL_MS = 4000;

// The CLI shows whatever its ide socket last reported as the selection, which is the
// only way to put the picked node in its prompt footer. Slashes read as a path there.
function selectionLabel(names: string[]): string | undefined {
  if (!names.length) return undefined;
  const shown = names.slice(0, 3).join(", ").replace(/\//g, "-");
  return `bolt: ${shown}${names.length > 3 ? ` +${names.length - 3}` : ""}`;
}

export function BoltTab({ visible }: { visible: boolean; groupActive: boolean }) {
  return (
    <div className="absolute inset-0" style={{ display: visible ? "block" : "none" }}>
      <ReactFlowProvider>
        <BoltTabInner />
      </ReactFlowProvider>
    </div>
  );
}

function BoltTabInner() {
  const record = useAtomValue(ontologyAtom);
  const view = useAtomValue(viewAtom);
  const directory = useAtomValue(ontologyDirectoryAtom);
  const isEmpty = useAtomValue(isEmptyAtom);
  const error = useAtomValue(ontologyErrorAtom);
  const selectedIds = useAtomValue(selectedIdsAtom);
  const highlighted = useAtomValue(highlightedIdsAtom);
  const filtered = useAtomValue(filteredIdsAtom);
  const focus = useAtomValue(focusIdsAtom);
  const changedFiles = useAtomValue(changedFilesAtom);
  const activeSession = useAtomValue(activeSessionAtom);
  const [query, setQuery] = useAtom(searchQueryAtom);
  const [stateFilter, setStateFilter] = useAtom(stateFilterAtom);
  const [sessionFilter, setSessionFilter] = useAtom(sessionFilterAtom);
  const [savedViewport, saveViewport] = useAtom(viewportAtom);
  const [savedPositions, savePositions] = useAtom(nodePositionsAtom);
  const setLiveSessions = useSetAtom(liveSessionsAtom);
  const refreshChanged = useSetAtom(refreshChangedFilesAtom);
  const selectNode = useSetAtom(selectNodeAtom);
  const selectNodes = useSetAtom(selectNodesAtom);
  const clearSelection = useSetAtom(clearSelectionAtom);
  const expandAll = useSetAtom(expandAllAtom);
  const collapseAll = useSetAtom(collapseAllAtom);
  const clearPositions = useSetAtom(clearPositionsAtom);
  const toggleExpanded = useSetAtom(toggleExpandedAtom);
  const setZoomTier = useSetAtom(zoomTierAtom);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges] = useEdgesState<Edge>([]);
  const { fitView, getNodes, setCenter } = useReactFlow();
  const searchRef = useRef<HTMLInputElement>(null);
  const [sidebarVisible, setSidebarVisible] = useState(true);

  const tierRef = useRef<Tier>("district");
  // Selecting the tier rather than the zoom is what keeps this off the render path:
  // four values, so a pan or a pinch only lands here when the world changes level.
  const tier = useStore((state) => {
    tierRef.current = zoomTier(state.transform[2], tierRef.current);
    return tierRef.current;
  });

  useEffect(() => {
    setZoomTier(tier);
  }, [tier, setZoomTier]);

  const laidRef = useRef("");
  const laidIdsRef = useRef(new Set<string>());
  const measuredRef = useRef("");
  const positionsRef = useRef(new Map<string, XY>());
  const programmaticRef = useRef(false);

  // Claude's own process listing is the only way to know which session is in this
  // repo, and it is the source of write attribution. Polled here rather than in the
  // tool path, where a disk read would eat the caller's timeout.
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const sessions = await window.claude.sessions("");
        if (alive) setLiveSessions(sessions);
      } catch {
        // A listing that fails just means no attribution this tick.
      }
    };
    void poll();
    const timer = setInterval(poll, SESSION_POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [setLiveSessions]);

  useEffect(() => {
    if (directory) void refreshChanged();
  }, [directory, refreshChanged]);

  const rfEdges = useMemo<Edge[]>(
    () =>
      view.edges.map((edge) => {
        const touches = selectedIds.has(edge.source) || selectedIds.has(edge.target);
        return {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          // A container endpoint with no port to speak through still needs a named
          // handle, or React Flow picks whichever it measured first.
          sourceHandle: edge.sourceHandle ?? (record?.containers[edge.source] ? "out" : undefined),
          targetHandle: edge.targetHandle ?? (record?.containers[edge.target] ? "in" : undefined),
          type: "boltEdge",
          data: {
            label: edge.types.join(", ") + (edge.count > 1 ? ` ×${edge.count}` : ""),
            state: edge.state,
            lit: !!focus && touches,
            faded: !!focus && !touches,
            showLabel: tierRank(tier) >= tierRank("building"),
          },
        };
      }),
    [view.edges, record, focus, selectedIds, tier],
  );

  // Architectural weight is a fact about the model, not about the camera, so it is
  // computed once per model rather than on every tier change.
  const weights = useMemo(() => {
    const out = new Map<string, number>();
    if (record) for (const id of Object.keys(record.components)) out.set(id, prominence(id, record));
    return out;
  }, [record]);

  const built = useMemo<Node[]>(() => {
    if (!record) return [];
    const owner = new Map<string, string>();
    for (const container of Object.values(record.containers))
      for (const member of container.componentIds) owner.set(member, container.id);

    return view.nodes.map((node) => {
      const dimmed = (!!filtered && !filtered.has(node.id)) || (!!focus && !focus.has(node.id));
      const base = {
        id: node.id,
        position: { x: 0, y: 0 },
        selected: selectedIds.has(node.id),
        ...(node.parentId ? { parentId: node.parentId, extent: "parent" as const } : {}),
      };
      if (node.kind === "container") {
        const container = record.containers[node.id]!;
        const inside =
          container.componentIds.length +
          Object.values(record.containers).filter((c) => c.parentId === node.id).length;
        const data: ContainerNodeData = {
          container,
          expanded: !!node.expanded,
          inside,
          dimmed,
          highlighted: highlighted.has(node.id),
          tier,
        };
        return { ...base, type: "boltContainer", data, zIndex: node.expanded ? 0 : 1 };
      }
      const component = record.components[node.id]!;
      const data: ComponentNodeData = {
        component,
        change: componentChange(component.codeReferences, changedFiles),
        dimmed,
        highlighted: highlighted.has(node.id),
        containerName: record.containers[owner.get(node.id) ?? ""]?.name ?? null,
        tier,
        open: !!node.expanded,
        size: weights.get(node.id) ?? 0.5,
      };
      // An opened landmark has to sit under whatever it holds.
      return { ...base, type: "boltNode", data, zIndex: node.expanded ? 2 : 3 };
    });
  }, [record, view.nodes, selectedIds, highlighted, filtered, focus, changedFiles, tier, weights]);

  // The shape is the thing worth re-laying out for: which nodes exist, what is open
  // and what is wired. Renaming a node or moving it through its lifecycle is not.
  const shapeKey = useMemo(
    () =>
      JSON.stringify([
        view.nodes.map((n) => [n.id, n.parentId ?? "", n.expanded ? 1 : 0]),
        view.edges.map((e) => [e.source, e.sourceHandle ?? "", e.target, e.targetHandle ?? ""]),
      ]),
    [view],
  );

  useEffect(() => {
    setEdges(rfEdges);
  }, [rfEdges, setEdges]);

  useEffect(() => {
    // A node the last layout never saw has no position to keep, and would sit at the
    // origin under whatever holds it. Crossing a zoom tier adds nodes, so the shape key
    // alone is not enough to say the placement still covers them.
    const covered = built.every((node) => laidIdsRef.current.has(node.id));
    if (shapeKey === laidRef.current && covered) {
      // Same shape: keep every position, including the ones the user dragged.
      setNodes((current) => {
        const previous = new Map(current.map((n) => [n.id, n]));
        return built.map((node) => {
          const was = previous.get(node.id);
          return was
            ? {
                ...node,
                position: was.position,
                // xyflow reads measured off the node it is handed: dropping it re-measures
                // everything, and useNodesInitialized never settles.
                measured: was.measured,
                width: was.width,
                height: was.height,
                style: was.style,
              }
            : node;
        });
      });
      return;
    }
    const laid = layoutNested(built, rfEdges).map((node) =>
      !node.parentId && savedPositions?.[node.id]
        ? { ...node, position: savedPositions[node.id] }
        : node,
    );
    positionsRef.current = new Map(laid.map((n) => [n.id, n.position]));
    laidRef.current = shapeKey;
    laidIdsRef.current = new Set(laid.map((n) => n.id));
    measuredRef.current = "";
    setNodes(laid);
  }, [built, rfEdges, shapeKey, savedPositions, setNodes]);

  // Pass two, on the sizes the cards actually rendered at. Estimating a card from its
  // content undercounts a wrapped description by 50px and more, and inside a box that
  // error compounds into overlap.
  const initialized = useNodesInitialized();
  useEffect(() => {
    if (!initialized || measuredRef.current === shapeKey || !nodes.length) return;
    measuredRef.current = shapeKey;
    // Measure off what xyflow currently holds, but lay out the set the view says exists:
    // reading getNodes() alone re-lays a stale set whenever a tier change is still in
    // flight, and the nodes it has not caught up to never get placed at all.
    const held = new Map(getNodes().map((n) => [n.id, n]));
    const sized = built.map((node) => {
      const was = held.get(node.id);
      return was
        ? { ...node, position: was.position, measured: was.measured, width: was.width, height: was.height, style: was.style }
        : node;
    });
    const laid = layoutNested(sized, rfEdges).map((node) =>
      !node.parentId && savedPositions?.[node.id]
        ? { ...node, position: savedPositions[node.id] }
        : node,
    );
    positionsRef.current = new Map(laid.map((n) => [n.id, n.position]));
    laidIdsRef.current = new Set(laid.map((n) => n.id));
    setNodes(laid);
    if (!savedViewport) {
      programmaticRef.current = true;
      requestAnimationFrame(() => {
        void fitView({ padding: 0.2, duration: 200 });
        setTimeout(() => (programmaticRef.current = false), 400);
      });
    }
  }, [initialized, shapeKey, nodes.length, built, getNodes, rfEdges, savedPositions, savedViewport, setNodes, fitView]);

  // Claude pointing at something is only useful if the camera follows it.
  useEffect(() => {
    if (!highlighted.size) return;
    const target = getNodes().find((n) => highlighted.has(n.id));
    if (!target) return;
    programmaticRef.current = true;
    setCenter(target.position.x + CARD_WIDTH / 2, target.position.y + CARD_HEIGHT / 2, {
      zoom: 1,
      duration: 250,
    });
    setTimeout(() => (programmaticRef.current = false), 400);
  }, [highlighted, getNodes, setCenter]);

  useEffect(() => {
    const names = [...selectedIds]
      .map((id) => record?.containers[id]?.name ?? record?.components[id]?.name)
      .filter((n): n is string => !!n);
    void window.mcp.selection({ filePath: selectionLabel(names), selection: CARET });
  }, [selectedIds, record]);

  // A stale "bolt: Carrier Submission" would sit in the CLI's footer for the rest of
  // the session if this were not cleared.
  useEffect(() => () => void window.mcp.selection({ selection: CARET }), []);

  const handleNodesChange = useCallback(
    (changes: NodeChange<Node>[]) => {
      onNodesChange(changes);
      const moved: Record<string, XY> = {};
      for (const change of changes) {
        if (change.type !== "position" || change.dragging || !change.position) continue;
        // Only a top-level node has a position of its own: a child's is derived from
        // the box it sits in.
        if (getNodes().find((n) => n.id === change.id)?.parentId) continue;
        moved[change.id] = change.position;
      }
      if (Object.keys(moved).length) savePositions(moved);
    },
    [onNodesChange, getNodes, savePositions],
  );

  // Entering is one motion: open the thing and fly into it, so the user travels deeper
  // into the same world instead of being handed a different diagram. The camera is
  // moved after the relayout, or it frames the box at the size it was before.
  const enter = useCallback(
    (id: string) => {
      toggleExpanded(id);
      programmaticRef.current = true;
      setTimeout(() => {
        void fitView({ nodes: [{ id }], padding: 0.35, duration: 400, maxZoom: 1.8 });
        setTimeout(() => (programmaticRef.current = false), 500);
      }, 160);
    },
    [toggleExpanded, fitView],
  );

  const toggleState = (state: string) => {
    const next = new Set(stateFilter);
    if (next.has(state as never)) next.delete(state as never);
    else next.add(state as never);
    setStateFilter(next);
  };

  return (
    <div className="bolt-world flex h-full w-full min-h-0" style={{ background: "var(--theme-bg)" }}>
      <div className="flex flex-col flex-1 min-w-0">
        <div
          className="flex items-center gap-1 px-2 py-1 flex-shrink-0"
          style={{ borderBottom: "1px solid var(--theme-border)", background: "var(--theme-bg-surface)" }}
        >
          <div className="flex items-center gap-1 flex-1 min-w-0">
            <MagnifyingGlass size={12} style={{ color: "var(--theme-fg-faint)" }} />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a responsibility, a type, a file"
              data-hint-group="bolt"
              className="flex-1 min-w-0 bg-transparent outline-none text-[11px]"
              style={{ color: "var(--theme-fg)" }}
            />
          </div>
          {LIFECYCLE_STATES.map((state) => (
            <button
              key={state}
              data-hint-group="bolt"
              onClick={() => toggleState(state)}
              className="bolt-chip cursor-pointer"
              style={
                stateFilter.has(state)
                  ? { background: "var(--theme-accent)", color: "var(--theme-bg)" }
                  : undefined
              }
              title={`Show only ${state}`}
            >
              {state}
            </button>
          ))}
          {activeSession && (
            <button
              data-hint-group="bolt"
              onClick={() => setSessionFilter(sessionFilter ? null : activeSession.sessionId)}
              className="bolt-chip cursor-pointer"
              style={
                sessionFilter ? { background: "var(--theme-accent)", color: "var(--theme-bg)" } : undefined
              }
              title="Only what this session wrote"
            >
              this session
            </button>
          )}
          <button data-hint-group="bolt" onClick={() => expandAll()} className="p-1 cursor-pointer" title="Open every container">
            <ArrowsOut size={12} style={{ color: "var(--theme-fg-muted)" }} />
          </button>
          <button data-hint-group="bolt" onClick={() => collapseAll()} className="p-1 cursor-pointer" title="Close every container">
            <ArrowsIn size={12} style={{ color: "var(--theme-fg-muted)" }} />
          </button>
          <button
            data-hint-group="bolt"
            onClick={() => {
              clearPositions();
              laidRef.current = "";
              measuredRef.current = "";
            }}
            className="p-1 cursor-pointer"
            title="Lay it out again"
          >
            <ArrowsClockwise size={12} style={{ color: "var(--theme-fg-muted)" }} />
          </button>
          <button
            data-hint-group="bolt"
            onClick={() => setSidebarVisible((v) => !v)}
            className="bolt-chip cursor-pointer"
            title="Toggle the panel"
          >
            panel
          </button>
        </div>

        {error && (
          <div
            className="px-2 py-1 text-[11px] flex-shrink-0"
            style={{ color: "var(--theme-error)", background: "color-mix(in srgb, var(--theme-error) 12%, transparent)" }}
          >
            {error}
          </div>
        )}

        <div className="relative flex-1 min-h-0">
          {isEmpty ? (
            <div className="absolute inset-0 flex items-center justify-center px-8">
              <div className="max-w-md text-center text-[12px] leading-[18px]" style={{ color: "var(--theme-fg-muted)" }}>
                Nothing modelled for this repo yet.
                <div className="mt-2 text-[11px]" style={{ color: "var(--theme-fg-faint)" }}>
                  Ask Claude to map an area of it: the responsibilities it is made of, what each
                  one holds, and how they interact. Plans land here too, as proposed pieces beside
                  what already exists.
                </div>
              </div>
            </div>
          ) : (
            <ReactFlow
              className="bolt-canvas"
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodesChange={handleNodesChange}
              onNodeClick={(event, node) => selectNode({ id: node.id, additive: event.metaKey || event.ctrlKey })}
              onNodeDoubleClick={(_event, node) => enter(node.id)}
              onPaneClick={() => clearSelection()}
              onSelectionChange={({ nodes: picked }) => {
                if (picked.length > 1) selectNodes(picked.map((n) => n.id));
              }}
              onMoveEnd={(_event, viewport) => {
                if (!programmaticRef.current) saveViewport(viewport);
              }}
              defaultViewport={savedViewport ?? undefined}
              fitView={!savedViewport}
              minZoom={0.1}
              maxZoom={3}
              nodesConnectable={false}
              proOptions={{ hideAttribution: true }}
            >
              <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="var(--theme-border-subtle)" />
              <Controls showInteractive={false} />
            </ReactFlow>
          )}
        </div>
      </div>

      {sidebarVisible && (
        <div
          className="flex-shrink-0 h-full min-h-0"
          style={{ width: 280, borderLeft: "1px solid var(--theme-border)" }}
        >
          <BoltSidebar />
        </div>
      )}
    </div>
  );
}
