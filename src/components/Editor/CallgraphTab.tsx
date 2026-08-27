import { useMemo, useCallback, useEffect, useRef, useState } from "react";
import { useAtom, getDefaultStore } from "jotai";
import {
  ReactFlow,
  MiniMap,
  Controls,
  Background,
  BackgroundVariant,
  SelectionMode,
  useNodesState,
  useReactFlow,
  useNodesInitialized,
  ReactFlowProvider,
  type Node,
  type Edge,
  type OnSelectionChangeParams,
  type NodeMouseHandler,
  type OnNodeDrag,
  type Connection,
  type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { computeHierarchicalLayout } from "../../services/graphLayout";
import {
  flowAtom,
  callgraphErrorAtom,
  filteredNodeIdsAtom,
  selectedNodeIdsAtom,
  callgraphSearchQueryAtom,
  connectedSessionAtom,
  callgraphSidebarVisibleAtom,
  selectNodeAtom,
  selectNodesAtom,
  clearSelectionAtom,
  viewportAtom,
  nodePositionsAtom,
  clearPositionsAtom,
  liveSessionsAtom,
  redrawingAtom,
  redrawFlowAtom,
  viewedStepsAtom,
  type Flow,
  type Draft,
  changedFilesAtom,
  refreshChangedFilesAtom,
  stepChange,
  draftAtom,
  isDraftingAtom,
  addDraftStepAtom,
  removeDraftStepAtom,
  setDraftEdgesAtom,
  discardDraftAtom,
  submitDraftAtom,
  draftBlockedReasonAtom,
  displayEdgesAtom,
  stepPromptsAtom,
  toggleDraftEdgeAtom,
  pairKey,
  type ClaudeSessionRef,
  type FlowEdge,
} from "../../stores/callgraphStore";
import { settingsAtom } from "../../stores/directoryStore";
import { FlowNode, MAX_NODE_FILES, type FlowNodeData } from "./FlowNode";
import { FlowEdge as FlowEdgeView, FlowEdgeMarkers, type FlowEdgeData } from "./FlowEdge";
import { CallgraphSidebar } from "./CallgraphSidebar";
import { MagnifyingGlass, ArrowsClockwise, CircleNotch, Graph, Sidebar, X, ArrowsIn, Plus, PaperPlaneTilt, Trash } from "@phosphor-icons/react";
import "./VisualizeTab.css";

const nodeTypes = { flowNode: FlowNode };
const edgeTypes = { flowEdge: FlowEdgeView };
// Stable empty list: a fresh [] every render would rebuild every edit handler.
const NO_EDGES: FlowEdge[] = [];
const NODE_WIDTH = 220;
// dagre takes one size for every node, so reserve for the tallest card in the
// flow rather than sizing each one.
const nodeSizeFor = (steps: { files: string[] }[]) => ({
  width: NODE_WIDTH,
  height:
    88 +
    12 *
      Math.max(
        0,
        ...steps.map((s) => Math.min(s.files.length, MAX_NODE_FILES) + (s.files.length > MAX_NODE_FILES ? 1 : 0)),
      ),
});
// The CLI composes its own selection footer from these params: with `text` left
// off it renders "In <filePath>", the only slot a step label reaches verbatim.
// A slash there would be read as a path and truncated to the tail.
const CARET = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

function selectionLabel(flow: Flow | null, ids: Set<string>): string | undefined {
  if (!flow || ids.size === 0) return undefined;
  const picked = flow.steps.map((s, i) => (ids.has(s.id) ? i + 1 : 0)).filter(Boolean);
  if (picked.length === 0) return undefined;
  if (picked.length > 1) return `Steps ${picked.join(", ")}`;
  return `${picked[0]}. ${flow.steps[picked[0] - 1].label.replace(/\//g, "-")}`;
}

export function CallgraphTab() {
  return (
    <ReactFlowProvider>
      <CallgraphTabInner />
    </ReactFlowProvider>
  );
}

function CallgraphTabInner() {
  const [flow] = useAtom(flowAtom);
  const [settings] = useAtom(settingsAtom);
  const [error] = useAtom(callgraphErrorAtom);
  const [filteredIds] = useAtom(filteredNodeIdsAtom);
  const [selectedIds] = useAtom(selectedNodeIdsAtom);
  const [searchQuery, setSearchQuery] = useAtom(callgraphSearchQueryAtom);
  const [connected, setConnected] = useAtom(connectedSessionAtom);
  const [sidebarVisible, setSidebarVisible] = useAtom(callgraphSidebarVisibleAtom);
  const [redrawing] = useAtom(redrawingAtom);
  const [, redrawFlow] = useAtom(redrawFlowAtom);
  const [viewed] = useAtom(viewedStepsAtom);
  const [changedFiles] = useAtom(changedFilesAtom);
  const [, refreshChangedFiles] = useAtom(refreshChangedFilesAtom);
  const [, selectNode] = useAtom(selectNodeAtom);
  const [, selectNodes] = useAtom(selectNodesAtom);
  const [, clearSelection] = useAtom(clearSelectionAtom);
  const [, saveViewport] = useAtom(viewportAtom);
  const [positions, savePositions] = useAtom(nodePositionsAtom);
  const [, clearPositions] = useAtom(clearPositionsAtom);
  const [draft] = useAtom(draftAtom);
  const [drafting] = useAtom(isDraftingAtom);
  const [draftBlocked] = useAtom(draftBlockedReasonAtom);
  const [, addDraftStep] = useAtom(addDraftStepAtom);
  const [, removeDraftStep] = useAtom(removeDraftStepAtom);
  const [, setDraftEdges] = useAtom(setDraftEdgesAtom);
  const [, discardDraft] = useAtom(discardDraftAtom);
  const [, submitDraft] = useAtom(submitDraftAtom);
  const [displayEdges] = useAtom(displayEdgesAtom);
  const [stepPrompts] = useAtom(stepPromptsAtom);
  const [, toggleDraftEdge] = useAtom(toggleDraftEdgeAtom);

  const { fitView, setViewport, getViewport, screenToFlowPosition } = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);
  const nodesInitialized = useNodesInitialized();

  const [nodes, setNodes, onNodesChange] = useNodesState([] as Node[]);
  const [edges, setEdges] = useState<Edge[]>([]);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const [localSearch, setLocalSearch] = useState(searchQuery);

  const [sessions, setSessions] = useAtom(liveSessionsAtom);

  const refreshSessions = useCallback(() => {
    window.claude.sessions(settings.directory).then(setSessions).catch(() => setSessions([]));
  }, [settings.directory, setSessions]);

  useEffect(() => {
    refreshSessions();
    const id = setInterval(refreshSessions, 3000);
    return () => clearInterval(id);
  }, [refreshSessions]);

  // Mirror the canvas selection into claude's prompt footer, the way an IDE
  // reports the file you are looking at.
  useEffect(() => {
    void window.mcp.selection({ filePath: selectionLabel(flow, selectedIds), selection: CARET });
  }, [flow, selectedIds]);

  // Leaving the flow leaves nothing selected; without this the footer keeps
  // pointing at a node the user can no longer see.
  useEffect(() => () => void window.mcp.selection({ selection: CARET }), []);

  useEffect(() => {
    refreshChangedFiles();
  }, [refreshChangedFiles, settings.directory, flow]);

  const handleRedraw = useCallback(() => {
    void redrawFlow();
  }, [redrawFlow]);

  const handleSearchSubmit = useCallback(() => {
    setSearchQuery(localSearch);
  }, [localSearch, setSearchQuery]);

  const handleSearchClear = useCallback(() => {
    setLocalSearch("");
    setSearchQuery("");
  }, [setSearchQuery]);

  const { baseNodes, baseEdges } = useMemo(() => {
    const bn: Node[] = (flow?.steps ?? []).map((step, i) => {
      const data: FlowNodeData = {
        index: i + 1,
        label: step.label,
        description: step.description,
        files: step.files,
        isViewed: viewed.has(step.id),
        change: stepChange(step.files, changedFiles),
        isSelected: false,
        // Search dims the misses rather than removing them, so the flow stays whole.
        isDimmed: !filteredIds.has(step.id),
        // A prompt box opens on this card once it is selected during a draft.
        isDrafting: drafting,
        prompt: stepPrompts[step.id] ?? "",
      };
      // Claude's steps are its own to redraw; the delete key only ever takes drafts.
      return { id: step.id, type: "flowNode", position: { x: 0, y: 0 }, deletable: false, data };
    });

    const dn: Node[] = (draft?.steps ?? []).map((step) => {
      const data: FlowNodeData = {
        index: 0,
        label: step.label,
        files: [],
        isViewed: false,
        change: null,
        isSelected: false,
        isDimmed: false,
        isDraft: true,
        prompt: step.prompt,
      };
      return { id: step.id, type: "flowNode", position: { x: 0, y: 0 }, deletable: true, data };
    });

    // A cut wire is still drawn, marked "removed" -- that mark IS the edit.
    const be: Edge[] = displayEdges.map((e) => ({
      id: pairKey(e),
      source: e.source,
      target: e.target,
      type: "flowEdge",
      data: { mark: e.mark, isHighlighted: false } as FlowEdgeData,
    }));

    return { baseNodes: [...bn, ...dn], baseEdges: be };
  }, [flow, draft, drafting, stepPrompts, displayEdges, filteredIds, viewed, changedFiles]);

  // Draft cards carry a textarea, so the estimate the first layout pass runs on
  // has to reserve for them; the measured pass then corrects it.
  const layoutSize = useMemo(() => {
    const size = nodeSizeFor(flow?.steps ?? []);
    return draft?.steps.length ? { ...size, height: Math.max(size.height, 150) } : size;
  }, [flow, draft]);

  const layoutRef = useRef<Node[]>([]);
  const programmaticMoveRef = useRef(false);
  // Bumped by Reset so the canvas re-lays out now, not on the next open.
  const [layoutEpoch, setLayoutEpoch] = useState(0);
  const measuredRef = useRef<{ flow: Flow | null; draft: Draft | null; epoch: number } | null>(null);

  useEffect(() => {
    if (baseNodes.length === 0) {
      setNodes([]);
      setEdges([]);
      layoutRef.current = [];
      return;
    }

    const store = getDefaultStore();
    const savedPositions = store.get(nodePositionsAtom);
    const laid = computeHierarchicalLayout(baseNodes, baseEdges, { ...layoutSize, stagger: true }).map((n) =>
      savedPositions?.[n.id] ? { ...n, position: savedPositions[n.id] } : n,
    );
    layoutRef.current = laid;
    setNodes(laid);
    setEdges(baseEdges);

    // Read imperatively: subscribing would re-render the canvas on every pan.
    const savedViewport = store.get(viewportAtom);
    programmaticMoveRef.current = true;
    requestAnimationFrame(() => {
      if (savedViewport) setViewport(savedViewport);
      else fitView({ padding: 0.2, duration: 300 });
      // Outlast fitView's animation, or its settle fires onMoveEnd and saves it.
      setTimeout(() => { programmaticMoveRef.current = false; }, 400);
    });
  }, [baseNodes, baseEdges, layoutSize, flow, layoutEpoch, setNodes, setEdges, fitView, setViewport]);

  // Second pass once ReactFlow has measured the cards. The first one runs on an
  // estimate that ignores how far a description wraps, which is most of the height.
  useEffect(() => {
    if (!nodesInitialized || baseNodes.length === 0) return;
    const m = measuredRef.current;
    if (m?.flow === flow && m.draft === draft && m.epoch === layoutEpoch) return;
    measuredRef.current = { flow, draft, epoch: layoutEpoch };

    const saved = getDefaultStore().get(nodePositionsAtom);
    setNodes((prev) =>
      computeHierarchicalLayout(prev, baseEdges, { ...layoutSize, stagger: true }).map((n) =>
        saved?.[n.id] ? { ...n, position: saved[n.id] } : n,
      ),
    );
    // Deliberately leaves the viewport alone -- the first pass already framed it.
  }, [nodesInitialized, baseNodes, baseEdges, layoutSize, flow, draft, layoutEpoch, setNodes]);

  useEffect(() => {
    if (layoutRef.current.length === 0) return;

    setNodes((prev) =>
      prev.map((node) => ({
        ...node,
        data: { ...node.data, isSelected: selectedIds.has(node.id) },
      })),
    );

    // Colour is the edge component's now; this only says which wires are in scope.
    setEdges((prev) =>
      prev.map((edge) => ({
        ...edge,
        data: {
          ...edge.data,
          isHighlighted: selectedIds.has(edge.source) || selectedIds.has(edge.target),
        },
      })),
    );
  }, [selectedIds, setNodes, setEdges]);

  const onNodeClick: NodeMouseHandler = useCallback(
    (event, node) => {
      selectNode({ nodeId: node.id, additive: event.metaKey || event.ctrlKey });
    },
    [selectNode],
  );

  const onSelectionChange = useCallback(
    (params: OnSelectionChangeParams) => {
      const nodeIds = params.nodes.map((n) => n.id);
      if (nodeIds.length > 0) selectNodes(nodeIds);
    },
    [selectNodes],
  );

  const onPaneClick = useCallback(() => {
    clearSelection();
  }, [clearSelection]);

  const onMoveEnd = useCallback(
    (_event: unknown, viewport: Viewport) => {
      if (programmaticMoveRef.current) return;
      saveViewport(viewport);
    },
    [saveViewport],
  );

  // Connect, reconnect and delete are all the same edit: recompute the pair list
  // and hand it over whole. Edge ids are `source->target`, so the mapping back to
  // a stored pair needs no lookup.
  const draftEdges = draft?.edges ?? NO_EDGES;

  // A hand-drawn wire is green from the first frame, and drawing one is enough to
  // start a draft -- there is no mode to enter first.
  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target) return;
      toggleDraftEdge({ source: c.source, target: c.target });
    },
    [toggleDraftEdge],
  );

  const onReconnect = useCallback(
    (oldEdge: Edge, c: Connection) => {
      if (!c.source || !c.target) return;
      setDraftEdges([
        ...draftEdges.filter((e) => pairKey(e) !== pairKey(oldEdge)),
        { source: c.source, target: c.target },
      ]);
    },
    [draftEdges, setDraftEdges],
  );

  const onEdgesDelete = useCallback(
    (deleted: Edge[]) => {
      const gone = new Set(deleted.map(pairKey));
      setDraftEdges(draftEdges.filter((e) => !gone.has(pairKey(e))));
    },
    [draftEdges, setDraftEdges],
  );

  // Only drafts get here: claude's nodes carry `deletable: false`.
  const onNodesDelete = useCallback(
    (deleted: Node[]) => {
      for (const n of deleted) removeDraftStep(n.id);
    },
    [removeDraftStep],
  );

  // Records every node in the drag, so moving a multi-selection saves all of them.
  const onNodeDragStop: OnNodeDrag = useCallback(
    (_event, _node, dragged) => {
      savePositions(Object.fromEntries(dragged.map((n) => [n.id, n.position])));
    },
    [savePositions],
  );

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") clearSelection();
      if ((e.metaKey || e.ctrlKey) && e.key === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [clearSelection]);

  const stepCount = flow?.steps.length ?? 0;
  const draftCount = draft?.steps.length ?? 0;

  // Spawn the card where the user is looking, and leave the view where it is.
  const handleAddStep = useCallback(() => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const vp = getViewport();
    const empty = baseNodes.length === 0;
    const id = addDraftStep();
    if (!rect || empty) return; // nothing framed yet -- let the first pass fitView it
    // Pin the view before the layout effect re-runs, or it re-fits and the card
    // lands somewhere other than where the user was looking.
    saveViewport(vp);
    const c = screenToFlowPosition({
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
    });
    // Successive adds cascade rather than stacking exactly on top of each other.
    const nudge = draftCount * 28;
    savePositions({
      [id]: {
        x: c.x - layoutSize.width / 2 + nudge,
        y: c.y - layoutSize.height / 2 + nudge,
      },
    });
  }, [
    baseNodes.length,
    draftCount,
    layoutSize,
    addDraftStep,
    saveViewport,
    savePositions,
    getViewport,
    screenToFlowPosition,
  ]);
  const hasPositions = Object.keys(positions ?? {}).length > 0;

  return (
    <div className="flex-1 flex h-full" data-hint-group="graph" style={{ background: "var(--theme-bg)" }}>
      <div className="flex-1 flex flex-col min-w-0">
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
              placeholder="Search steps and files (Enter)"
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

          <div className="ml-auto flex items-center gap-1">
            <span className="text-[10px] mr-1" style={{ color: "var(--theme-fg-faint)" }}>
              {drafting
                ? `Draft \u00b7 ${draftCount} new`
                : stepCount === 1
                  ? "1 step"
                  : `${stepCount} steps`}
            </span>
            <button
              onClick={handleAddStep}
              className="p-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
              style={{ color: drafting ? "var(--theme-accent)" : "var(--theme-fg-faint)" }}
              title="Sketch a step onto the flow"
            >
              <Plus size={14} />
            </button>
            {drafting && (
              <>
                <button
                  onClick={() => submitDraft()}
                  disabled={!!draftBlocked}
                  className="p-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)] disabled:opacity-40 disabled:cursor-default"
                  style={{ color: draftBlocked ? "var(--theme-fg-faint)" : "var(--theme-accent)" }}
                  title={draftBlocked ?? "Send the flow to Claude and have it plan the new steps"}
                >
                  <PaperPlaneTilt size={14} />
                </button>
                <button
                  onClick={() => discardDraft()}
                  className="p-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
                  style={{ color: "var(--theme-fg-faint)" }}
                  title="Throw the draft away and go back to the flow as drawn"
                >
                  <Trash size={14} />
                </button>
              </>
            )}
            {hasPositions && (
              <button
                onClick={() => {
                  clearPositions();
                  setLayoutEpoch((n) => n + 1);
                }}
                className="p-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
                style={{ color: "var(--theme-fg-faint)" }}
                title="Reset the layout, dropping every node you moved"
              >
                <ArrowsIn size={14} />
              </button>
            )}
            {connected &&
              // The redraw runs headless now, so the button is the only place the
              // work is visible at all -- swap it for a loader rather than spinning
              // the refresh glyph, which reads as a restless button.
              (redrawing ? (
                <span
                  className="p-1 flex items-center"
                  style={{ color: "var(--theme-accent)" }}
                  title="Redrawing…"
                >
                  <CircleNotch size={14} className="animate-spin" />
                </span>
              ) : (
                <button
                  onClick={handleRedraw}
                  className="p-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
                  style={{ color: "var(--theme-fg-faint)" }}
                  title="Redraw the flow without touching the conversation"
                >
                  <ArrowsClockwise size={14} />
                </button>
              ))}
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

        <div ref={canvasRef} className="flex-1 visualize-flow relative">
          <FlowEdgeMarkers />
          {nodes.length > 0 ? (
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodesChange={onNodesChange}
              onNodeClick={onNodeClick}
              onSelectionChange={onSelectionChange}
              onPaneClick={onPaneClick}
              onMoveEnd={onMoveEnd}
              onNodeDragStop={onNodeDragStop}
              onConnect={onConnect}
              onReconnect={onReconnect}
              onEdgesDelete={onEdgesDelete}
              onNodesDelete={onNodesDelete}
              nodesConnectable
              edgesFocusable={drafting}
              edgesReconnectable={drafting}
              deleteKeyCode={drafting ? ["Backspace", "Delete"] : null}
              selectionMode={SelectionMode.Partial}
              selectionOnDrag
              multiSelectionKeyCode="Meta"
              minZoom={0.1}
              maxZoom={2}
              proOptions={{ hideAttribution: true }}
            >
              <MiniMap nodeStrokeWidth={3} style={{ backgroundColor: "var(--theme-bg-surface)" }} />
              <Controls />
              <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--theme-border-subtle)" />
            </ReactFlow>
          ) : (
            <EmptyState connected={connected} sessionCount={sessions.length} error={error} />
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
  // The connection outlives the tab now, so the chip has to be the way back to
  // the picker -- otherwise the first session you pick is the only one you get.
  const [picking, setPicking] = useState(false);

  if (connected && !picking) {
    return (
      <button
        onClick={() => {
          onRefresh();
          setPicking(true);
        }}
        className="flex items-center gap-1.5 text-[11px] px-2 py-1 rounded flex-shrink-0 cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
        style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg-muted)", maxWidth: 260 }}
        title={`${connected.label ?? connected.sessionId} \u2014 click to connect a different session`}
      >
        <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: "var(--theme-accent)" }} />
        <span className="truncate">{connected.label ?? `pid ${connected.pid}`}</span>
      </button>
    );
  }

  return (
    <select
      autoFocus={picking}
      value=""
      onFocus={onRefresh}
      onBlur={() => setPicking(false)}
      onChange={(e) => {
        setPicking(false);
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
        {sessions.length === 0
          ? "No Claude sessions here"
          : connected
            ? "Keep the current session"
            : "Connect a Claude session"}
      </option>
      {sessions
        .filter((s) => s.sessionId !== connected?.sessionId)
        .map((s) => (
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
  error,
}: {
  connected: ClaudeSessionRef | null;
  sessionCount: number;
  error: string | null;
}) {
  let message: string;
  if (error) {
    message = error;
  } else if (!connected) {
    message =
      sessionCount === 0
        ? "No Claude session is running in this directory. Start one, then connect it."
        : "Connect a Claude session to see the flow it's working on.";
  } else {
    message = `Waiting on ${connected.label ?? `pid ${connected.pid}`} to describe what it's working on.`;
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
