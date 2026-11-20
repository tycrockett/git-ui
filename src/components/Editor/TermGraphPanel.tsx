import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { selectAtom } from "jotai/utils";
import {
  ReactFlow,
  Background,
  BaseEdge,
  EdgeLabelRenderer,
  BackgroundVariant,
  ViewportPortal,
  Handle,
  MarkerType,
  Position,
  applyNodeChanges,
  getSmoothStepPath,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeChange,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { DotsThreeVertical } from "@phosphor-icons/react";
import {
  GRID,
  NODE_HEIGHT,
  NODE_STATUSES,
  moveNodeAtom,
  openGraphAtom,
  readSavedGraphs,
  removeFromGraphAtom,
  replaceGraphAtom,
  saveGraph,
  setGraphNameAtom,
  setEdgeBendAtom,
  setGraphPageAtom,
  setGraphShareAtom,
  setLandmarkAtom,
  setNodeDescriptionAtom,
  snap,
  termGraphAtom,
  uniqueGraphName,
  upsertGraphAtom,
  type GraphNode,
  type SavedGraph,
  type TermGraph,
  DEFAULT_SHARE,
} from "../../stores/termGraphStore";
import { claudePidOf, openFileAtLineAtom, openFileAtom, terminalStatusAtom } from "../../stores/editorStore";
import { kindIcon } from "./boltIcons";
import { STYLES, TOKENS, TranscriptPanel } from "./TranscriptPanel";
import { BoardPanel } from "./BoardPanel";

type FlowNode = Node<{ node: GraphNode }, "term">;

const hidden = { opacity: 0, width: 1, height: 1, minWidth: 0, minHeight: 0, border: 0 };

function TermNode({ data, selected }: NodeProps<FlowNode>) {
  const n = data.node;
  const KindIcon = kindIcon(n.kind);
  const tint = n.color ?? "var(--theme-accent)";
  return (
    <div
      className="transcript-card px-2 py-3 flex flex-row gap-2 items-start leading-[1.35] text-xs"
      style={{
        width: "max-content",
        maxWidth: 360,
        minHeight: NODE_HEIGHT,
        borderRadius: 10,
        backgroundColor: n.color ? `color-mix(in srgb, ${n.color} 10%, var(--tx-card))` : "var(--tx-card)",
        color: "var(--tx-text)",
        border: `1px ${n.status === "explore" ? "dashed" : "solid"} ${n.status === "explore" ? "var(--theme-accent)" : "var(--tx-line)"}`,
        boxShadow: selected ? "var(--tx-shadow), 0 0 0 1px var(--theme-accent)" : "var(--tx-shadow)",
        opacity: n.status === "ignore" ? 0.4 : 1,
      }}
    >
      <Handle type="target" position={Position.Left} style={hidden} />
      {KindIcon && (
        <span
          className="shrink-0 w-6 h-6 flex items-center justify-center"
          style={{ borderRadius: 6, background: `color-mix(in srgb, ${tint} 14%, transparent)` }}
        >
          <KindIcon size={14} style={{ color: tint }} />
        </span>
      )}
      <span className="flex-1 min-w-0 flex flex-col gap-px">
        {n.kind && (
          <span className="text-[10px] truncate" style={{ color: "var(--tx-text-3)" }}>
            {n.kind}
          </span>
        )}
        <span className={`truncate font-semibold ${n.status === "ignore" ? "line-through" : ""}`}>{n.title}</span>
        {n.description && (
          <span className="text-[10px] leading-snug whitespace-pre-wrap" style={{ color: "var(--tx-text-2)" }}>
            {n.description}
          </span>
        )}
      </span>
      <Handle type="source" position={Position.Right} style={hidden} />
    </div>
  );
}

const nodeTypes = { term: TermNode };

type FlowEdge = Edge<{ termId: string; label?: string; color: string; centerX?: number; centerY?: number }, "bend">;

function BendEdge({ id, data, markerEnd, style, ...p }: EdgeProps<FlowEdge>) {
  const setBend = useSetAtom(setEdgeBendAtom);
  const { screenToFlowPosition } = useReactFlow();
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const bend = drag ?? (data?.centerX !== undefined ? { x: data.centerX, y: data.centerY! } : undefined);
  const [path, labelX, labelY] = getSmoothStepPath({ ...p, borderRadius: 0, centerX: bend?.x, centerY: bend?.y });

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    let at: { x: number; y: number } | null = null;
    const onMove = (ev: MouseEvent) => {
      const f = screenToFlowPosition({ x: ev.clientX, y: ev.clientY });
      at = { x: snap(f.x), y: snap(f.y) };
      setDrag(at);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      if (at && data) setBend({ termId: data.termId, edgeId: id, bend: at });
      setDrag(null);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} />
      <EdgeLabelRenderer>
        <div
          onMouseDown={startDrag}
          onDoubleClick={() => data && setBend({ termId: data.termId, edgeId: id, bend: null })}
          title="Drag to move the bend, double-click to reset"
          className={`nodrag nopan absolute cursor-move font-mono ${data?.label ? "px-1 text-[10px]" : "w-2 h-2 rounded-full opacity-0 hover:opacity-100"}`}
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            pointerEvents: "all",
            color: data?.color,
            background: data?.label ? "var(--theme-bg)" : data?.color,
          }}
        >
          {data?.label}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

const edgeTypes = { bend: BendEdge };

const CARET = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

const describe = (n: GraphNode) =>
  [
    `graph node "${n.title}"`,
    n.kind && `[${n.kind}]`,
    n.status && `{${n.status}}`,
    n.file && `${n.file}${n.line ? `:${n.line}` : ""}`,
    n.description,
  ]
    .filter(Boolean)
    .join(" ");

function reportNodes(cwd: string, ns: GraphNode[]) {
  if (ns.length === 0) return void window.mcp.selection({ selection: CARET, cwd });
  const n = ns[0];
  if (ns.length === 1 && n.file) {
    const line = Math.max(0, (n.line ?? 1) - 1);
    return void window.mcp.selection({
      filePath: n.file.startsWith("/") ? n.file : `${cwd}/${n.file}`,
      selection: { start: { line, character: 0 }, end: { line, character: 0 } },
      text: describe(n),
      cwd,
    });
  }
  void window.mcp.selection({
    filePath: `graph: ${ns.map((x) => x.title).join(", ")}`,
    selection: CARET,
    text: ns.map(describe).join("\n"),
    cwd,
  });
}

function NodeDetail({ termId, cwd, node }: { termId: string; cwd: string; node: GraphNode }) {
  const setDescription = useSetAtom(setNodeDescriptionAtom);
  const removeNodes = useSetAtom(removeFromGraphAtom);
  const upsert = useSetAtom(upsertGraphAtom);
  const openAtLine = useSetAtom(openFileAtLineAtom);
  const openFile = useSetAtom(openFileAtom);
  const [description, setDraft] = useState(node.description ?? "");
  useEffect(() => setDraft(node.description ?? ""), [node.id, node.description]);

  const open = () => {
    if (!node.file) return;
    const filePath = node.file.startsWith("/") ? node.file : `${cwd}/${node.file}`;
    if (node.line) void openAtLine({ filePath, line: node.line, column: 1 });
    else void openFile(filePath);
  };

  const button = "px-2 py-0.5 rounded cursor-pointer text-xs";
  const buttonStyle = { background: "var(--theme-bg)", color: "var(--theme-fg)" };
  return (
    <div
      className="flex flex-col gap-1.5 p-2 text-xs"
      style={{ borderTop: "1px solid var(--theme-border, var(--theme-bg-surface))", background: "var(--theme-bg-surface)" }}
    >
      <div className="flex items-center gap-2">
        <span className="font-mono truncate flex-1" style={{ color: "var(--theme-fg)" }}>
          {node.title}
        </span>
        {node.file && (
          <button className={button} style={buttonStyle} onClick={open}>
            Open
          </button>
        )}
        {NODE_STATUSES.map((s) => (
          <button
            key={s}
            className={button}
            style={node.status === s ? { background: "var(--theme-accent)", color: "var(--theme-bg)" } : buttonStyle}
            onClick={() => upsert({ termId, nodes: [{ id: node.id, status: node.status === s ? "" : s }] })}
          >
            {s === "explore" ? "Explore" : "Ignore"}
          </button>
        ))}
        <button className={button} style={buttonStyle} onClick={() => removeNodes({ termId, nodeIds: [node.id] })}>
          Remove
        </button>
      </div>
      <textarea
        rows={2}
        placeholder="Description"
        value={description}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => description !== (node.description ?? "") && setDescription({ termId, nodeId: node.id, description })}
        className="rounded px-2 py-1 resize-none outline-none"
        style={{ background: "var(--theme-bg)", color: "var(--theme-fg)" }}
      />
    </div>
  );
}

function useAutoSave(termId: string, graph: TermGraph) {
  const setName = useSetAtom(setGraphNameAtom);
  const hasNodes = graph.nodes.length > 0;
  const firstTitle = graph.nodes[0]?.title;

  useEffect(() => {
    if (graph.name || !firstTitle) return;
    void readSavedGraphs().then((saved) => setName({ termId, name: uniqueGraphName(firstTitle, saved) }));
  }, [termId, graph.name, firstTitle, setName]);

  useEffect(() => {
    if (!graph.name || !hasNodes) return;
    const t = setTimeout(() => void saveGraph(graph.name!, graph), 1000);
    return () => clearTimeout(t);
  }, [graph.name, graph.nodes, graph.edges, hasNodes]);
}

function GraphMenu({ termId, graph }: { termId: string; graph: TermGraph }) {
  const replaceGraph = useSetAtom(replaceGraphAtom);
  const setGraphName = useSetAtom(setGraphNameAtom);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [saved, setSaved] = useState<Record<string, SavedGraph>>({});

  const toggle = () => {
    if (!open) void readSavedGraphs().then(setSaved);
    setOpen(!open);
  };
  const save = async () => {
    const n = name.trim();
    if (!n || !graph.nodes.length) return;
    await saveGraph(n, graph);
    setGraphName({ termId, name: n });
    setName("");
    setOpen(false);
  };
  const load = (name: string, g: SavedGraph) => {
    replaceGraph({ termId, nodes: g.nodes, edges: g.edges, name });
    setOpen(false);
  };

  const row = "w-full text-left px-2 py-1 rounded cursor-pointer truncate hover:bg-[var(--theme-bg)]";
  const names = Object.keys(saved).sort((a, b) => saved[b].savedAt - saved[a].savedAt);
  return (
    <div className="absolute top-2 left-2 z-10 text-xs">
      <button
        onClick={toggle}
        className="p-1 rounded cursor-pointer flex items-center gap-1.5"
        style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)" }}
        title="Graph actions"
      >
        <DotsThreeVertical size={14} weight="bold" />
        {graph.name && (
          <span className="truncate max-w-48 pr-1" style={{ color: "var(--theme-fg-muted)" }}>
            {graph.name}
          </span>
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0" onClick={() => setOpen(false)} />
          <div
            className="absolute mt-1 w-56 p-1 rounded flex flex-col gap-0.5 shadow-lg"
            style={{ background: "var(--theme-bg-surface)", color: "var(--theme-fg)", border: "1px solid var(--theme-border, var(--theme-bg))" }}
          >
            <div className="flex gap-1 p-1">
              <input
                autoFocus
                placeholder="Save as…"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void save()}
                className="flex-1 min-w-0 rounded px-2 py-1 outline-none"
                style={{ background: "var(--theme-bg)", color: "var(--theme-fg)" }}
              />
              <button
                onClick={() => void save()}
                disabled={!name.trim() || !graph.nodes.length}
                className="px-2 rounded cursor-pointer disabled:opacity-40 disabled:cursor-default"
                style={{ background: "var(--theme-bg)" }}
              >
                Save
              </button>
            </div>
            {names.length > 0 && (
              <>
                <div className="px-2 pt-1 text-[10px]" style={{ color: "var(--theme-fg-muted)" }}>
                  Load
                </div>
                {names.map((n) => (
                  <button key={n} className={row} onClick={() => load(n, saved[n])}>
                    {n}
                  </button>
                ))}
              </>
            )}
            {graph.nodes.length > 0 && (
              <button
                className={row}
                style={{ color: "var(--theme-fg-muted)" }}
                onClick={async () => {
                  if (graph.name) await saveGraph(graph.name, graph);
                  replaceGraph({ termId, nodes: [], edges: [] });
                  setOpen(false);
                }}
              >
                New
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function TermGraphPanel({ termId, cwd }: { termId: string; cwd: string }) {
  const graph = useAtomValue(termGraphAtom(termId));
  useAutoSave(termId, graph);
  const moveNode = useSetAtom(moveNodeAtom);
  const setLandmark = useSetAtom(setLandmarkAtom);
  const [nodes, setNodes] = useState<FlowNode[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const reported = useRef("");
  const [flow, setFlow] = useState<ReactFlowInstance<FlowNode> | null>(null);

  useEffect(() => {
    if (flow) requestAnimationFrame(() => void flow.fitView({ padding: 0.2, duration: 200 }));
  }, [flow, graph.nodes.length]);

  useEffect(() => {
    setNodes((prev) =>
      graph.nodes.map((n) => ({
        id: n.id,
        type: "term",
        position: { x: n.x, y: n.y },
        data: { node: n },
        selected: prev.find((p) => p.id === n.id)?.selected ?? false,
      })),
    );
  }, [graph.nodes]);

  const edges = useMemo<FlowEdge[]>(
    () =>
      graph.edges.map((e) => {
        const hot = e.from === selectedId || e.to === selectedId;
        const color = hot ? "var(--theme-accent)" : "var(--theme-fg-muted)";
        return {
          id: e.id,
          source: e.from,
          target: e.to,
          type: "bend",
          data: { termId, label: e.label, color, centerX: e.centerX, centerY: e.centerY },
          zIndex: hot ? 1 : 0,
          style: { stroke: color, strokeWidth: 1.25 },
          markerEnd: { type: MarkerType.ArrowClosed, color },
        };
      }),
    [graph.edges, selectedId, termId],
  );

  const selected = graph.nodes.find((n) => n.id === selectedId);

  useEffect(() => () => void window.mcp.selection({ selection: CARET, cwd }), [cwd]);

  return (
    <div className="h-full flex flex-col" style={{ ...TOKENS, background: "var(--theme-bg)" }}>
      <style>{STYLES}</style>
      <div className="flex-1 min-h-0 relative">
        <GraphMenu termId={termId} graph={graph} />
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={(changes: NodeChange<FlowNode>[]) => setNodes((ns) => applyNodeChanges(changes, ns))}
          onNodeDragStop={(_, _n, dragged) =>
            moveNode({ termId, moves: dragged.map((d) => ({ nodeId: d.id, x: d.position.x, y: d.position.y })) })
          }
          onNodeClick={(_, n) => setSelectedId(n.id)}
          onSelectionChange={({ nodes: picked }) => {
            const key = picked.map((p) => p.id).sort().join("\0");
            if (key === reported.current) return;
            reported.current = key;
            reportNodes(cwd, picked.map((p) => (p as FlowNode).data.node));
          }}
          multiSelectionKeyCode={["Meta", "Shift"]}
          onPaneClick={(e) => {
            setSelectedId(null);
            if (!(e.metaKey || e.ctrlKey) || !flow) return setLandmark({ termId, landmark: null });
            const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
            const at = { x: Math.round(p.x / GRID) * GRID, y: Math.round(p.y / GRID) * GRID };
            setLandmark({ termId, landmark: at });
            reported.current = "";
            void window.mcp.selection({
              filePath: `graph landmark @${at.x},${at.y}`,
              selection: CARET,
              text: `graph landmark at ${at.x},${at.y} — new nodes go here`,
              cwd,
            });
          }}
          snapToGrid
          snapGrid={[GRID, GRID]}
          nodesConnectable={false}
          deleteKeyCode={null}
          onInit={setFlow}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={GRID} color="var(--theme-fg-muted)" size={0.8} />
          {graph.landmark && (
            <ViewportPortal>
              <div
                className="absolute rounded-full"
                style={{
                  left: graph.landmark.x - 6,
                  top: graph.landmark.y - 6,
                  width: 12,
                  height: 12,
                  border: "2px solid var(--theme-accent)",
                  boxShadow: "0 0 0 4px color-mix(in srgb, var(--theme-accent) 25%, transparent)",
                  pointerEvents: "none",
                }}
              />
            </ViewportPortal>
          )}
        </ReactFlow>
      </div>
      {selected && <NodeDetail key={selected.id} termId={termId} cwd={cwd} node={selected} />}
    </div>
  );
}

// The terminal keeps its own ResizeObserver, so narrowing it here re-fits the pty.
// `joinsLeft`/`joinsRight`: that edge borders another editor column, whose frame supplies the other half of the gap.
// `below` sits under the terminal's frame on the canvas, not inside it; `beside` sits to the frame's
// right, as tall as the frame, and renders nothing when it has nothing to show.
export function TermGraphSplit({
  termId,
  cwd,
  visible,
  joinsLeft,
  joinsRight,
  below,
  beside,
  children,
}: {
  termId: string;
  cwd: string;
  visible: boolean;
  joinsLeft: boolean;
  joinsRight: boolean;
  below?: ReactNode;
  beside?: ReactNode;
  children: ReactNode;
}) {
  const graph = useAtomValue(termGraphAtom(termId));
  const setShare = useSetAtom(setGraphShareAtom);
  const setPage = useSetAtom(setGraphPageAtom);
  const page = graph.page ?? "transcript";
  const share = graph.share ?? DEFAULT_SHARE;
  const split = useRef<HTMLDivElement>(null);

  // A claude starting in this terminal opens the panel once; closing it with cmd+t sticks until the next claude.
  const claudePid = useAtomValue(
    useMemo(() => selectAtom(terminalStatusAtom, (s) => claudePidOf(s[termId])), [termId]),
  );
  const openGraph = useSetAtom(openGraphAtom);
  useEffect(() => {
    if (claudePid) openGraph({ termId, claudePid });
  }, [claudePid, termId, openGraph]);

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const total = split.current?.getBoundingClientRect().width || 1;
    const onMove = (ev: MouseEvent) => setShare({ termId, share: share - (ev.clientX - startX) / total });
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div ref={split} className="absolute inset-0 flex" style={{ display: visible ? "flex" : "none" }}>
      {/* Framed like a transcript band: the canvas shows as a margin around a rounded box the terminal fills. */}
      <div
        className={`relative flex-1 min-w-0 flex flex-col gap-2 py-3 ${joinsLeft ? "pl-1.5" : "pl-3"} ${joinsRight && !graph.open ? "pr-1.5" : "pr-3"}`}
        style={{ ...TOKENS, background: "var(--tx-canvas)" }}
      >
        <div className="flex-1 min-h-0 flex gap-2">
          <div className="relative flex-1 min-w-0 rounded-[12px] overflow-hidden" style={{ border: "1px solid color-mix(in srgb, var(--theme-fg) 9%, transparent)" }}>
            {children}
          </div>
          {beside}
        </div>
        {below}
      </div>
      {graph.open && (
        <>
          <div
            onMouseDown={startDrag}
            className="w-1 cursor-col-resize shrink-0"
            style={{ background: "var(--theme-bg-surface)" }}
          />
          <div className="shrink-0 min-w-0 flex flex-col" style={{ width: `${share * 100}%`, background: "var(--theme-bg)" }}>
            <div className="flex shrink-0 text-xs" style={{ borderBottom: "1px solid var(--theme-bg-surface)" }}>
              {(["graph", "transcript", "board"] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => setPage({ termId, page: p })}
                  className="px-3 py-1 cursor-pointer"
                  style={{
                    color: p === page ? "var(--theme-fg)" : "var(--theme-fg-muted)",
                    borderBottom: `2px solid ${p === page ? "var(--theme-accent)" : "transparent"}`,
                  }}
                >
                  {p}
                </button>
              ))}
            </div>
            <div className="flex-1 min-h-0">
              {page === "graph" ? (
                <TermGraphPanel termId={termId} cwd={cwd} />
              ) : page === "board" ? (
                <BoardPanel termId={termId} />
              ) : (
                <TranscriptPanel termId={termId} />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
