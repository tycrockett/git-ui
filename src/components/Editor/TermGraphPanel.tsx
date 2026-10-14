import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Handle,
  MarkerType,
  Position,
  applyNodeChanges,
  type Edge,
  type Node,
  type NodeChange,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import {
  GRID,
  NODE_HEIGHT,
  moveNodeAtom,
  nodeWidth,
  removeFromGraphAtom,
  setGraphWidthAtom,
  setNodeDescriptionAtom,
  termGraphAtom,
  type GraphNode,
} from "../../stores/termGraphStore";
import { openFileAtLineAtom, openFileAtom } from "../../stores/editorStore";
import { queueSubmit } from "../../stores/terminalSendStore";

type FlowNode = Node<{ node: GraphNode }, "term">;

const hidden = { opacity: 0, width: 1, height: 1, minWidth: 0, minHeight: 0, border: 0 };

function TermNode({ data, selected }: NodeProps<FlowNode>) {
  const n = data.node;
  return (
    <div
      className="rounded px-3 font-mono text-xs flex flex-col justify-center"
      style={{
        width: nodeWidth(n),
        minHeight: NODE_HEIGHT,
        background: "var(--theme-bg-surface)",
        color: "var(--theme-fg)",
        border: `1px solid ${selected ? "var(--theme-accent)" : "var(--theme-border, var(--theme-fg-muted))"}`,
      }}
    >
      <Handle type="target" position={Position.Left} style={hidden} />
      {n.kind && (
        <span className="text-[10px] leading-tight" style={{ color: "var(--theme-fg-muted)" }}>
          {n.kind}
        </span>
      )}
      <span className="truncate">{n.title}</span>
      {n.description && (
        <span className="text-[10px] font-sans leading-snug py-1 whitespace-pre-wrap" style={{ color: "var(--theme-fg-muted)" }}>
          {n.description}
        </span>
      )}
      <Handle type="source" position={Position.Right} style={hidden} />
    </div>
  );
}

const nodeTypes = { term: TermNode };

const where = (n: GraphNode) => (n.file ? ` (${n.file}${n.line ? `:${n.line}` : ""})` : "");

function NodeDetail({ termId, cwd, node }: { termId: string; cwd: string; node: GraphNode }) {
  const setDescription = useSetAtom(setNodeDescriptionAtom);
  const removeNodes = useSetAtom(removeFromGraphAtom);
  const openAtLine = useSetAtom(openFileAtLineAtom);
  const openFile = useSetAtom(openFileAtom);
  const [description, setDraft] = useState(node.description ?? "");
  const [question, setQuestion] = useState("");
  useEffect(() => setDraft(node.description ?? ""), [node.id, node.description]);

  const send = (text: string) => {
    void queueSubmit(termId, text);
    setQuestion("");
  };
  const ask = () => question.trim() && send(`About graph node "${node.title}"${where(node)}: ${question.trim()}`);
  const branch = () =>
    send(
      `Branch off graph node "${node.title}"${where(node)}: ${question.trim() || "what does it connect to?"} Add what you find as nodes and edges with graphUpsert, connected from "${node.id}".`,
    );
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
      <div className="flex items-center gap-1.5">
        <input
          placeholder="Ask about this node…"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && ask()}
          className="flex-1 rounded px-2 py-1 outline-none"
          style={{ background: "var(--theme-bg)", color: "var(--theme-fg)" }}
        />
        <button className={button} style={buttonStyle} onClick={ask}>
          Ask
        </button>
        <button className={button} style={buttonStyle} onClick={branch}>
          Branch
        </button>
      </div>
    </div>
  );
}

function TermGraphPanel({ termId, cwd }: { termId: string; cwd: string }) {
  const graph = useAtomValue(termGraphAtom(termId));
  const moveNode = useSetAtom(moveNodeAtom);
  const [nodes, setNodes] = useState<FlowNode[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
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

  const edges = useMemo<Edge[]>(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        source: e.from,
        target: e.to,
        label: e.label,
        type: "step",
        style: { stroke: "var(--theme-fg-muted)", strokeWidth: 1.25 },
        labelStyle: { fill: "var(--theme-fg-muted)", fontSize: 10 },
        labelBgStyle: { fill: "var(--theme-bg)" },
        markerEnd: { type: MarkerType.ArrowClosed, color: "var(--theme-fg-muted)" },
      })),
    [graph.edges],
  );

  const selected = graph.nodes.find((n) => n.id === selectedId);

  return (
    <div className="h-full flex flex-col" style={{ background: "var(--theme-bg)" }}>
      <div className="flex-1 min-h-0">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={(changes: NodeChange<FlowNode>[]) => setNodes((ns) => applyNodeChanges(changes, ns))}
          onNodeDragStop={(_, n) => moveNode({ termId, nodeId: n.id, x: n.position.x, y: n.position.y })}
          onNodeClick={(_, n) => setSelectedId(n.id)}
          onPaneClick={() => setSelectedId(null)}
          snapToGrid
          snapGrid={[GRID, GRID]}
          nodesConnectable={false}
          deleteKeyCode={null}
          onInit={setFlow}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={GRID} color="var(--theme-fg-muted)" size={0.8} />
        </ReactFlow>
      </div>
      {selected && <NodeDetail key={selected.id} termId={termId} cwd={cwd} node={selected} />}
    </div>
  );
}

// The terminal keeps its own ResizeObserver, so narrowing it here re-fits the pty.
export function TermGraphSplit({
  termId,
  cwd,
  visible,
  children,
}: {
  termId: string;
  cwd: string;
  visible: boolean;
  children: ReactNode;
}) {
  const graph = useAtomValue(termGraphAtom(termId));
  const setWidth = useSetAtom(setGraphWidthAtom);

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = graph.width;
    const onMove = (ev: MouseEvent) => setWidth({ termId, width: startWidth - (ev.clientX - startX) });
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div className="absolute inset-0 flex" style={{ display: visible ? "flex" : "none" }}>
      <div className="relative flex-1 min-w-0">{children}</div>
      {graph.open && (
        <>
          <div
            onMouseDown={startDrag}
            className="w-1 cursor-col-resize shrink-0"
            style={{ background: "var(--theme-bg-surface)" }}
          />
          <div className="shrink-0 min-w-0" style={{ width: graph.width }}>
            <TermGraphPanel termId={termId} cwd={cwd} />
          </div>
        </>
      )}
    </div>
  );
}
