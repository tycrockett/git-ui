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
import { buildFlowMarkdown } from "../../services/flowExport";
import { shellQuote } from "../../services/flowPrompt";
import { getPrForBranch } from "../../services/git/gitUtils";
import {
  flowAtom,
  flowErrorAtom,
  filteredNodeIdsAtom,
  selectedNodeIdsAtom,
  highlightedIdsAtom,
  stepStatusAtom,
  stepPhaseAtom,
  flowSearchQueryAtom,
  activeSessionAtom,
  pinnedSessionAtom,
  isBrowsingAtom,
  browsedSessionAtom,
  activeRecordAtom,
  flowSidebarVisibleAtom,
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
  flowDirectoryAtom,
  stepPromptsAtom,
  toggleDraftEdgeAtom,
  pairKey,
  type FlowEdge,
} from "../../stores/flowStore";
import { settingsAtom } from "../../stores/directoryStore";
import { hintModeActiveAtom } from "../../stores/hintStore";
import { FlowNode, type FlowNodeData } from "./FlowNode";
import {
  MAX_NODE_FILES,
  MAX_NODE_HIGHLIGHTS,
  MAX_NODE_ANCHORS,
  proseLines,
} from "../../services/flowText";
import { FlowEdge as FlowEdgeView, FlowEdgeMarkers, type FlowEdgeData } from "./FlowEdge";
import { FlowSidebar } from "./FlowSidebar";
import { MagnifyingGlass, ArrowsClockwise, CircleNotch, Graph, Sidebar, X, ArrowsIn, Plus, PaperPlaneTilt, Trash, SelectionSlash, CaretDown, Export } from "@phosphor-icons/react";
import "./FlowTab.css";

const nodeTypes = { flowNode: FlowNode };
const edgeTypes = { flowEdge: FlowEdgeView };
// Stable empty list: a fresh [] every render would rebuild every edit handler.
const NO_EDGES: FlowEdge[] = [];
const NODE_WIDTH = 220;
// dagre takes one size for every node, so reserve for the tallest card in the
// flow rather than sizing each one. Only what the card actually draws counts, so
// the caps are the same ones FlowNode renders with; highlights count double
// because they wrap on a 220px card where a basename or an anchor does not.
type CardContent = { files: string[]; summary?: string; highlights?: string[]; anchors?: string[] };

// The summary is the tallest block the card draws and wraps to roughly this many
// characters at 10px on a 220px card; leaving it out of the estimate laid the
// first pass out ~100px short and every card jumped when the measured pass ran.
const SUMMARY_CHARS_PER_LINE = 38;
const SUMMARY_LINE_HEIGHT = 14;

// Per line, then summed: a branch mapping's line breaks are drawn, so measuring the
// whole summary as one run reserves one row for what the card draws as four.
const summaryLines = (s: CardContent) =>
  proseLines(s.summary ?? "").reduce(
    (n, line) => n + Math.max(1, Math.ceil(line.text.length / SUMMARY_CHARS_PER_LINE)),
    0,
  );

const cardRows = (s: CardContent) =>
  Math.min(s.files.length, MAX_NODE_FILES) +
  (s.files.length > MAX_NODE_FILES ? 1 : 0) +
  2 * Math.min(s.highlights?.length ?? 0, MAX_NODE_HIGHLIGHTS) +
  Math.min(s.anchors?.length ?? 0, MAX_NODE_ANCHORS);

const nodeSizeFor = (steps: CardContent[]) => ({
  width: NODE_WIDTH,
  height:
    88 +
    12 * Math.max(0, ...steps.map(cardRows)) +
    SUMMARY_LINE_HEIGHT * Math.max(0, ...steps.map(summaryLines)),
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

export function FlowTab() {
  return (
    <ReactFlowProvider>
      <FlowTabInner />
    </ReactFlowProvider>
  );
}

function FlowTabInner() {
  const [flow] = useAtom(flowAtom);
  const [settings] = useAtom(settingsAtom);
  const [error] = useAtom(flowErrorAtom);
  const [filteredIds] = useAtom(filteredNodeIdsAtom);
  const [selectedIds] = useAtom(selectedNodeIdsAtom);
  const [highlightedIds] = useAtom(highlightedIdsAtom);
  const [stepStatus] = useAtom(stepStatusAtom);
  const [phases] = useAtom(stepPhaseAtom);
  const [searchQuery, setSearchQuery] = useAtom(flowSearchQueryAtom);
  const [active] = useAtom(activeSessionAtom);
  const [, setPinned] = useAtom(pinnedSessionAtom);
  const [browsing] = useAtom(isBrowsingAtom);
  const [, setBrowsed] = useAtom(browsedSessionAtom);
  const [record] = useAtom(activeRecordAtom);
  const [sidebarVisible, setSidebarVisible] = useAtom(flowSidebarVisibleAtom);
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
  const [flowDirectory] = useAtom(flowDirectoryAtom);
  const [stepPrompts] = useAtom(stepPromptsAtom);
  const [, toggleDraftEdge] = useAtom(toggleDraftEdgeAtom);

  // The flow follows the focused claude, which can be running anywhere. A session
  // outside this workspace is shown as disconnected rather than acted on.
  // A browsed flow is the one you asked for, so where the focused claude happens
  // to be running says nothing about it.
  const disconnected = !browsing && !!active && active.cwd !== settings.directory;

  const { fitView, setViewport, getViewport, screenToFlowPosition } = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);
  const nodesInitialized = useNodesInitialized();

  const [nodes, setNodes, onNodesChange] = useNodesState([] as Node[]);
  const [edges, setEdges] = useState<Edge[]>([]);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const [localSearch, setLocalSearch] = useState(searchQuery);

  const [sessions, setSessions] = useAtom(liveSessionsAtom);

  const refreshSessions = useCallback(() => {
    // Every session, not just this workspace's: the terminal you are focused in
    // may be running claude somewhere else entirely.
    window.claude.sessions("").then(setSessions).catch(() => setSessions([]));
  }, [setSessions]);

  useEffect(() => {
    refreshSessions();
    const id = setInterval(refreshSessions, 3000);
    return () => clearInterval(id);
  }, [refreshSessions]);

  // Mirror the canvas selection into claude's prompt footer, the way an IDE
  // reports the file you are looking at.
  useEffect(() => {
    void window.mcp.selection(
      disconnected || browsing
        ? { selection: CARET }
        : { filePath: selectionLabel(flow, selectedIds), selection: CARET },
    );
  }, [flow, selectedIds, disconnected, browsing]);

  // Leaving the flow leaves nothing selected; without this the footer keeps
  // pointing at a node the user can no longer see.
  useEffect(() => () => void window.mcp.selection({ selection: CARET }), []);

  useEffect(() => {
    refreshChangedFiles();
  }, [refreshChangedFiles, settings.directory, flow]);

  const handleRedraw = useCallback(() => {
    void redrawFlow();
  }, [redrawFlow]);

  // The box is seeded from the atom at mount, but claude can set the query too --
  // without this a tool-set filter dims the canvas while the input still reads empty.
  useEffect(() => setLocalSearch(searchQuery), [searchQuery]);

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
        summary: step.summary,
        tags: step.tags,
        highlights: step.highlights,
        anchors: step.anchors,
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

  // Selection, claude's pointer and its progress marks are derived at render rather
  // than written into node data: the layout effect rebuilds `nodes` wholesale
  // whenever baseNodes changes, so anything an effect wrote there loses the race and
  // the ring disappears under a drag. They stay out of the baseNodes memo for the
  // opposite reason -- that memo drives the layout, and re-laying out on every status
  // change would re-frame the canvas.
  const viewNodes = useMemo(
    () =>
      nodes.map((n) => {
        const d = n.data as FlowNodeData;
        const isSelected = selectedIds.has(n.id);
        const isHighlighted = highlightedIds.has(n.id);
        const status = stepStatus?.[n.id] ?? null;
        const phase = phases[n.id] ?? "next";
        // Same object back when nothing changed, so a drag frame re-renders one card.
        return d.isSelected === isSelected &&
          d.isHighlighted === isHighlighted &&
          d.status === status &&
          d.phase === phase
          ? n
          : { ...n, data: { ...d, isSelected, isHighlighted, status, phase } };
      }),
    [nodes, selectedIds, highlightedIds, stepStatus, phases],
  );

  // Colour is the edge component's; this only says which wires are in scope.
  const viewEdges = useMemo(
    () =>
      edges.map((e) => {
        const on = selectedIds.has(e.source) || selectedIds.has(e.target);
        // The wire the work is crossing right now: behind it is done, ahead is not.
        const live = phases[e.source] === "done" && phases[e.target] !== "done";
        const d = (e.data ?? {}) as FlowEdgeData;
        return d.isHighlighted === on && d.live === live
          ? e
          : { ...e, data: { ...d, isHighlighted: on, live } };
      }),
    [edges, selectedIds, phases],
  );

  // Claude pointing gives the user no cursor to orient by, so frame what it pointed
  // at. Flagged like every other programmatic move, or fitView's settle fires
  // onMoveEnd and saves claude's camera as the user's viewport.
  const highlightKey = [...highlightedIds].join();
  useEffect(() => {
    if (!highlightKey || layoutRef.current.length === 0) return;
    programmaticMoveRef.current = true;
    fitView({
      nodes: highlightKey.split(",").map((id) => ({ id })),
      duration: 300,
      padding: 0.3,
      maxZoom: 1,
    });
    const t = setTimeout(() => { programmaticMoveRef.current = false; }, 400);
    return () => clearTimeout(t);
  }, [highlightKey, fitView]);

  const onNodeClick: NodeMouseHandler = useCallback(
    (event, node) => {
      const additive = event.metaKey || event.ctrlKey;
      selectNode({ nodeId: node.id, additive });
      // A label jump has no cursor to orient by, so frame the card it landed on.
      if (!additive && getDefaultStore().get(hintModeActiveAtom)) {
        fitView({ nodes: [{ id: node.id }], duration: 300, minZoom: 1, maxZoom: 1 });
      }
    },
    [selectNode, fitView],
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

  if (disconnected) {
    return (
      <div className="flex-1 flex flex-col h-full" data-hint-group="flow" style={{ background: "var(--theme-bg)" }}>
        <div
          className="flex items-center gap-2 px-3 py-1.5 flex-shrink-0"
          style={{ borderBottom: "1px solid var(--theme-border)" }}
        >
          <ActiveSession
            active={active}
            disconnected
            sessions={[]}
            onPin={setPinned}
            onRefresh={refreshSessions}
          />
        </div>
        <div className="flex-1 relative">
          <EmptyState
            active={active}
            sessionCount={sessions.length}
            error={error}
            foreignDir={active?.cwd.replace(settings.home, "~")}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex h-full" data-hint-group="flow" style={{ background: "var(--theme-bg)" }}>
      <div className="flex-1 flex flex-col min-w-0">
        <div
          className="flex items-center gap-2 px-3 py-1.5 flex-shrink-0"
          style={{ borderBottom: "1px solid var(--theme-border)" }}
        >
          {browsing ? (
            <BrowsedSession
              label={record?.label ?? null}
              directory={record?.directory ?? ""}
              home={settings.home}
              onClear={() => setBrowsed(null)}
            />
          ) : (
            <ActiveSession
              active={active}
              sessions={sessions.filter((s) => s.cwd === settings.directory)}
              onPin={setPinned}
              onRefresh={refreshSessions}
            />
          )}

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
            {selectedIds.size > 0 && (
              <button
                onClick={() => clearSelection()}
                className="p-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
                style={{ color: "var(--theme-fg-faint)" }}
                title="Clear the selection"
              >
                <SelectionSlash size={14} />
              </button>
            )}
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
            {active && !browsing &&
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
            {flow && (
              <ExportMenu flow={flow} label={record?.label ?? null} directory={flowDirectory} />
            )}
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

        <div ref={canvasRef} className="flex-1 flow-canvas relative" data-hint-group="flow-node">
          <FlowEdgeMarkers />
          {nodes.length > 0 ? (
            <ReactFlow
              nodes={viewNodes}
              edges={viewEdges}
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
              <div data-hint-group="flow">
                <MiniMap nodeStrokeWidth={3} style={{ backgroundColor: "var(--theme-bg-surface)" }} />
                <Controls />
              </div>
              <Background variant={BackgroundVariant.Lines} gap={40} size={1} color="color-mix(in srgb, var(--theme-accent) 10%, transparent)" />
            </ReactFlow>
          ) : (
            <EmptyState active={active} sessionCount={sessions.length} error={error} />
          )}
        </div>
      </div>

      {sidebarVisible && <FlowSidebar />}
    </div>
  );
}

// No picking while a Bolt terminal has focus: the session you are working in is
// the session on screen, and the chip only says which one that is. The select is
// the way to reach a claude running outside Bolt, which no amount of focus finds.
function ActiveSession({
  active,
  sessions,
  onPin,
  onRefresh,
  disconnected,
}: {
  active: ClaudeSession | null;
  sessions: ClaudeSession[];
  onPin: (sessionId: string) => void;
  onRefresh: () => void;
  disconnected?: boolean;
}) {
  if (active) {
    return (
      <div
        className="flex items-center gap-1.5 text-[11px] px-2 py-1 rounded flex-shrink-0"
        style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg-muted)", maxWidth: 260 }}
        title={disconnected ? active.cwd : active.label ?? active.sessionId}
      >
        <span
          className="w-1.5 h-1.5 rounded-full flex-shrink-0"
          style={{ background: disconnected ? "var(--theme-warning)" : "var(--theme-accent)" }}
        />
        <span className="truncate">
          {disconnected ? "Disconnected" : active.label ?? `pid ${active.pid}`}
        </span>
      </div>
    );
  }

  return <SessionPicker sessions={sessions} onPin={onPin} onRefresh={onRefresh} />;
}

// A stored flow, opened from the gallery. Clearing it hands the canvas back to
// whatever session is focused.
function BrowsedSession({
  label,
  directory,
  home,
  onClear,
}: {
  label: string | null;
  directory: string;
  home: string;
  onClear: () => void;
}) {
  return (
    <div
      className="flex items-center gap-1.5 text-[11px] px-2 py-1 rounded flex-shrink-0"
      style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg-muted)", maxWidth: 300 }}
      title={directory}
    >
      <Graph size={11} className="flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }} />
      <span className="truncate">{label ?? (home ? directory.replace(home, "~") : directory)}</span>
      <button
        onClick={onClear}
        className="cursor-pointer flex-shrink-0"
        style={{ color: "var(--theme-fg-faint)" }}
        title="Stop viewing this stored flow"
      >
        <X size={10} />
      </button>
    </div>
  );
}

// Export lands in one of three places, so it is a menu rather than a button. The
// PR is resolved when the menu opens, not when the item is clicked: naming the
// number in the label is what makes posting a deliberate act rather than a
// surprise, and there is nothing to confirm afterwards.
function ExportMenu({ flow, label, directory }: { flow: Flow; label: string | null; directory: string }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [pr, setPr] = useState<{ state: string; url: string } | null | undefined>(undefined);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as HTMLElement)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // The result of the last export, cleared so a stale "Copied" never reads as the
  // outcome of the next one. A trailing ellipsis means still running, and blanking
  // that would read as the post having finished.
  useEffect(() => {
    if (!status || status.endsWith("…")) return;
    const id = setTimeout(() => setStatus(null), 4000);
    return () => clearTimeout(id);
  }, [status]);

  const markdown = useCallback(
    () => buildFlowMarkdown(flow, { label, directory }),
    [flow, label, directory],
  );

  const handleOpen = useCallback(() => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setPr(undefined);
    getPrForBranch(directory).then(setPr, () => setPr(null));
  }, [open, directory]);

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(markdown());
    setStatus("Copied");
    setOpen(false);
  }, [markdown]);

  const handleSave = useCallback(async () => {
    setOpen(false);
    const path = await window.dialog.saveFile(`${directory.replace(/\/+$/, "")}/flow.md`);
    if (!path) return;
    try {
      await window.file.write(path, markdown());
      setStatus(`Saved to ${path.split("/").pop()}`);
    } catch (err: any) {
      setStatus(err?.message || "Could not write the file");
    }
  }, [directory, markdown]);

  const handlePost = useCallback(async () => {
    setOpen(false);
    setStatus("Posting…");
    // cli:run hands back a __cliError rather than throwing, so the retry branches
    // on the result: a `||` in the shell would post twice if gh ever succeeded
    // while exiting non-zero. The cleared tokens are the same inherited-GITHUB_TOKEN
    // problem PR_CMD documents in gitUtils.
    const post = (prefix: string) =>
      window.cli.run(`${prefix}gh pr comment --body ${shellQuote(markdown())}`, [], directory);
    let res: any = await post("");
    if (res?.__cliError) res = await post("GITHUB_TOKEN= GH_TOKEN= ");
    setStatus(res?.__cliError ? res.message || "Could not post the comment" : "Posted to the PR");
  }, [directory, markdown]);

  const prLabel =
    pr === undefined
      ? "Looking for a PR…"
      : pr && pr.state === "OPEN"
        ? `Post to PR ${prNumber(pr.url)}`
        : pr
          ? `PR ${prNumber(pr.url)} is ${pr.state.toLowerCase()}`
          : "No PR for this branch";

  return (
    <div className="relative flex items-center" ref={ref}>
      {status && (
        <span className="text-[10px] mr-1 truncate max-w-[180px]" style={{ color: "var(--theme-fg-faint)" }}>
          {status}
        </span>
      )}
      <button
        onClick={handleOpen}
        className="p-1 rounded cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
        style={{ color: open ? "var(--theme-accent)" : "var(--theme-fg-faint)" }}
        title="Export the flow as markdown, with a mermaid diagram"
      >
        <Export size={14} />
      </button>
      {open && (
        <div
          data-hint-group="overlay"
          className="absolute right-0 top-full mt-1 z-50 min-w-[220px] rounded-md shadow-lg py-1 dropdown-animate-in"
          style={{ background: "var(--theme-bg-widget)", border: "1px solid var(--theme-border)" }}
        >
          <MenuItem onClick={handleCopy}>Copy to clipboard</MenuItem>
          <MenuItem onClick={handleSave}>Save to file…</MenuItem>
          <MenuItem onClick={handlePost} disabled={!pr || pr.state !== "OPEN"}>
            {prLabel}
          </MenuItem>
        </div>
      )}
    </div>
  );
}

// gh gives back the PR's url, and its last segment is the number.
const prNumber = (url: string) => `#${url.split("/").pop()}`;

function MenuItem({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center gap-2 px-2 py-1 text-left text-[11px] cursor-pointer hover:bg-[var(--theme-bg-hover)] disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent"
      style={{ color: "var(--theme-fg-muted)" }}
    >
      <span className="truncate">{children}</span>
    </button>
  );
}

// Buttons, not a <select>: the OS draws native options, so label mode can't reach them.
function SessionPicker({
  sessions,
  onPin,
  onRefresh,
}: {
  sessions: ClaudeSession[];
  onPin: (sessionId: string) => void;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as HTMLElement)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative flex-shrink-0" ref={ref}>
      <button
        onClick={() => {
          if (!open) onRefresh();
          setOpen(!open);
        }}
        className="flex items-center gap-1 text-[11px] px-2 py-1 rounded cursor-pointer outline-none"
        style={{
          background: "var(--theme-bg-input)",
          color: "var(--theme-fg)",
          border: "1px solid var(--theme-border)",
          maxWidth: 260,
        }}
        title="Pin a Claude session to this flow"
      >
        <span className="truncate">
          {sessions.length === 0 ? "No Claude sessions here" : "Pick a Claude session"}
        </span>
        <CaretDown size={10} className="flex-shrink-0" />
      </button>
      {open && sessions.length > 0 && (
        <div
          data-hint-group="overlay"
          className="absolute left-0 top-full mt-1 z-50 min-w-[220px] max-w-[340px] rounded-md shadow-lg py-1 dropdown-animate-in"
          style={{ background: "var(--theme-bg-widget)", border: "1px solid var(--theme-border)" }}
        >
          <div className="max-h-[60vh] overflow-y-auto">
            {sessions.map((s) => (
              <button
                key={s.pid}
                onClick={() => {
                  onPin(s.sessionId);
                  setOpen(false);
                }}
                title={s.label ?? s.sessionId}
                className="flex w-full items-center gap-2 px-2 py-1 text-left text-[11px] cursor-pointer hover:bg-[var(--theme-bg-hover)]"
                style={{ color: "var(--theme-fg-muted)" }}
              >
                <span className="truncate">{s.label ?? `pid ${s.pid}`}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function EmptyState({
  active,
  sessionCount,
  error,
  foreignDir,
}: {
  active: ClaudeSession | null;
  sessionCount: number;
  error: string | null;
  foreignDir?: string;
}) {
  let message: string;
  if (foreignDir) {
    message = `Claude is running in ${foreignDir}, not this workspace.`;
  } else if (error) {
    message = error;
  } else if (!active) {
    message =
      sessionCount === 0
        ? "No Claude session is running. Start one in a terminal, then focus it."
        : "Focus a terminal running Claude to see the flow it's working on.";
  } else {
    message = `Waiting on ${active.label ?? `pid ${active.pid}`} to describe what it's working on.`;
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
