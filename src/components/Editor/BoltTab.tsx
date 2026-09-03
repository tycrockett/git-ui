import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesInitialized,
  useOnViewportChange,
  useNodesState,
  useReactFlow,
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
import { layoutWorld } from "../../services/ontology/nest";
import { edgeWeight, tierOf, type Tier } from "../../services/ontology/marks";
import { LIFECYCLE_STATES, type XY } from "../../services/ontology/types";
import {
  activeSessionAtom,
  changedFilesAtom,
  clearSelectionAtom,
  collapseAllAtom,
  componentChange,
  clearPositionsAtom,
  detailAtom,
  expandAllAtom,
  filteredIdsAtom,
  focusIdAtom,
  highlightedIdsAtom,
  neighborhoodAtom,
  isEmptyAtom,
  liveSessionsAtom,
  nodePositionsAtom,
  ontologyAtom,
  ontologyDirectoryAtom,
  ontologyErrorAtom,
  refreshChangedFilesAtom,
  rolesAtom,
  searchQueryAtom,
  selectNodeAtom,
  selectNodesAtom,
  selectedIdsAtom,
  sessionFilterAtom,
  stateFilterAtom,
  viewAtom,
  viewportAtom,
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
  const changedFiles = useAtomValue(changedFilesAtom);
  const roles = useAtomValue(rolesAtom);
  const roleOf = useCallback(
    (id: string) => roles.component.get(id) ?? roles.region.get(id) ?? "mixed",
    [roles],
  );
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
  const setDetail = useSetAtom(detailAtom);
  const setFocus = useSetAtom(focusIdAtom);
  const hood = useAtomValue(neighborhoodAtom);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges] = useEdgesState<Edge>([]);
  const { fitView, getNodes } = useReactFlow();
  const [sidebarVisible, setSidebarVisible] = useState(true);
  // The territory outlines, keyed by container. Kept out of node.data because the
  // same-shape fast path below carries position and size forward but not data.
  const [hulls, setHulls] = useState<Record<string, string>>({});

  const laidRef = useRef("");
  const measuredRef = useRef("");
  const positionsRef = useRef(new Map<string, XY>());
  const programmaticRef = useRef(false);
  const hostRef = useRef<HTMLDivElement>(null);
  const tierRef = useRef<Tier>(3);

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
      view.edges
        // contains is nesting and implements is identity. Neither is an arrow.
        .filter((edge) => edgeWeight(edge.types) !== "none")
        .map((edge) => ({
          id: edge.id,
          source: edge.source,
          target: edge.target,
          // A container endpoint with no port to speak through still needs a named
          // handle, or React Flow picks whichever it measured first.
          sourceHandle: edge.sourceHandle ?? (record?.containers[edge.source] ? "out" : undefined),
          targetHandle: edge.targetHandle ?? (record?.containers[edge.target] ? "in" : undefined),
          type: "boltEdge",
          // How responsibilities interact is worth seeing from further out than how
          // the code does. The class is what the tier CSS gates on.
          className: `w-${edgeWeight(edge.types)}`,
          markerEnd: { type: MarkerType.Arrow, width: 12, height: 12 },
          data: {
            label: edge.types.join(", ") + (edge.count > 1 ? ` ×${edge.count}` : ""),
            state: edge.state,
            lit: false,
          },
        })),
    [view.edges, record],
  );

  // Focus is painted, not rebuilt: spreading the node keeps its `data` by reference,
  // so BoltNode's memo short-circuits and only the wrapper divs re-render on hover.
  const styledNodes = useMemo(
    () =>
      hood
        ? nodes.map((node) => ({
            ...node,
            className: [node.className, hood.nodes.has(node.id) ? "is-lit" : "is-dim"]
              .filter(Boolean)
              .join(" "),
          }))
        : nodes,
    [nodes, hood],
  );

  const styledEdges = useMemo(
    () =>
      hood
        ? edges.map((edge) => {
            const lit = hood.edges.has(edge.id);
            return {
              ...edge,
              className: [edge.className, lit ? "is-lit" : "is-dim"].filter(Boolean).join(" "),
              data: { ...(edge.data as object), lit },
            } as Edge;
          })
        : edges,
    [edges, hood],
  );

  const built = useMemo<Node[]>(() => {
    if (!record) return [];

    return view.nodes.map((node) => {
      const dimmed = !!filtered && !filtered.has(node.id);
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
          role: roles.region.get(node.id) ?? "mixed",
          hull: hulls[node.id] ?? null,
        };
        return {
          ...base,
          type: "boltContainer",
          data,
          className: node.expanded ? "is-open" : undefined,
          zIndex: node.expanded ? 0 : 1,
        };
      }
      const component = record.components[node.id]!;
      const data: ComponentNodeData = {
        component,
        change: componentChange(component.codeReferences, changedFiles),
        dimmed,
        highlighted: highlighted.has(node.id),
        role: roles.component.get(node.id) ?? "compute",
      };
      return { ...base, type: "boltNode", data, zIndex: 2 };
    });
  }, [record, view.nodes, selectedIds, highlighted, filtered, changedFiles, roles, hulls]);

  // The shape is the thing worth re-laying out for: which nodes exist, what is open
  // and what is wired. Renaming a node or moving it through its lifecycle is not.
  const shapeKey = useMemo(
    () =>
      JSON.stringify([
        view.nodes.map((n) => [n.id, n.parentId ?? "", n.expanded ? 1 : 0, roleOf(n.id)]),
        view.edges.map((e) => [e.source, e.sourceHandle ?? "", e.target, e.targetHandle ?? ""]),
      ]),
    [view, roleOf],
  );

  useEffect(() => {
    setEdges(rfEdges);
  }, [rfEdges, setEdges]);

  useEffect(() => {
    if (shapeKey === laidRef.current) {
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
    const world = layoutWorld(built, view.edges, roleOf);
    const laid = world.nodes.map((node) =>
      !node.parentId && savedPositions?.[node.id]
        ? { ...node, position: savedPositions[node.id] }
        : node,
    );
    positionsRef.current = new Map(laid.map((n) => [n.id, n.position]));
    laidRef.current = shapeKey;
    measuredRef.current = "";
    setHulls(world.hulls);
    setNodes(laid);
  }, [built, view.edges, roleOf, shapeKey, savedPositions, setNodes]);

  // Pass two, on the sizes the cards actually rendered at. Estimating a card from its
  // content undercounts a wrapped description by 50px and more, and inside a box that
  // error compounds into overlap.
  const initialized = useNodesInitialized();
  useEffect(() => {
    if (!initialized || measuredRef.current === shapeKey || !nodes.length) return;
    measuredRef.current = shapeKey;
    const world = layoutWorld(getNodes(), view.edges, roleOf);
    const laid = world.nodes.map((node) =>
      !node.parentId && savedPositions?.[node.id]
        ? { ...node, position: savedPositions[node.id] }
        : node,
    );
    positionsRef.current = new Map(laid.map((n) => [n.id, n.position]));
    setHulls(world.hulls);
    setNodes(laid);
    if (!savedViewport) {
      programmaticRef.current = true;
      requestAnimationFrame(() => {
        void fitView({ padding: 0.2, duration: 200 });
        setTimeout(() => (programmaticRef.current = false), 400);
      });
    }
  }, [initialized, shapeKey, nodes.length, getNodes, view.edges, roleOf, savedPositions, savedViewport, setNodes, fitView]);

  // Zoom is semantic, not just geometric. useOnViewportChange writes a callback into
  // xyflow's store rather than subscribing to the transform, so this runs per frame
  // during a gesture without re-rendering anything -- and only a tier crossing, three
  // of them across the whole range, touches the DOM at all.
  useOnViewportChange({
    onChange: ({ zoom }) => {
      const next = tierOf(zoom, tierRef.current);
      if (next === tierRef.current) return;
      tierRef.current = next;
      hostRef.current?.setAttribute("data-tier", String(next));
      // The only tier that changes what exists rather than what is painted.
      setDetail(next === 4);
    },
  });

  // Claude pointing at something is only useful if the camera follows it.
  useEffect(() => {
    if (!highlighted.size) return;
    const target = getNodes().find((n) => highlighted.has(n.id));
    if (!target) return;
    programmaticRef.current = true;
    // fitView resolves absolute position and measured size; target.position is
    // parent-relative for a child and a card-sized guess is wrong for a container.
    void fitView({ nodes: [{ id: target.id }], padding: 0.35, duration: 250, maxZoom: 1 });
    setTimeout(() => (programmaticRef.current = false), 400);
  }, [highlighted, getNodes, fitView]);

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

  const toggleState = (state: string) => {
    const next = new Set(stateFilter);
    if (next.has(state as never)) next.delete(state as never);
    else next.add(state as never);
    setStateFilter(next);
  };

  return (
    <div className="flex h-full w-full min-h-0" style={{ background: "var(--theme-bg)" }}>
      <div className="flex flex-col flex-1 min-w-0">
        <div
          className="flex items-center gap-1 px-2 py-1 flex-shrink-0"
          style={{ borderBottom: "1px solid var(--theme-border)", background: "var(--theme-bg-surface)" }}
        >
          <div className="flex items-center gap-1 flex-1 min-w-0">
            <MagnifyingGlass size={12} style={{ color: "var(--theme-fg-faint)" }} />
            <input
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

        <div
          ref={hostRef}
          className="bolt-host relative flex-1 min-h-0"
          data-tier="3"
          data-focus={hood ? "" : undefined}
        >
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
              nodes={styledNodes}
              edges={styledEdges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodesChange={handleNodesChange}
              onNodeClick={(event, node) => selectNode({ id: node.id, additive: event.metaKey || event.ctrlKey })}
              onPaneClick={() => clearSelection()}
              onNodeMouseEnter={(_event, node) => setFocus(node.id)}
              onNodeMouseLeave={() => setFocus(null)}
              onSelectionChange={({ nodes: picked }) => {
                if (picked.length > 1) selectNodes(picked.map((n) => n.id));
              }}
              onMoveEnd={(_event, viewport) => {
                if (!programmaticRef.current) saveViewport(viewport);
              }}
              defaultViewport={savedViewport ?? undefined}
              fitView={!savedViewport}
              minZoom={0.1}
              maxZoom={2}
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
