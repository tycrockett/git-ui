import { useEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  ReactFlow,
  Background,
  BaseEdge,
  BackgroundVariant,
  MarkerType,
  getSmoothStepPath,
  type Edge,
  type EdgeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import { GRID } from "../../stores/termGraphStore";
import { PULSE_MS, applyTailEventsAtom, resetTranscriptAtom, transcriptAtom, type Pulse } from "../../stores/transcriptStore";
import { openFileAtom, terminalStatusAtom } from "../../stores/editorStore";
import { TermNode, type FlowNode } from "./TermGraphPanel";

type PulseFlowEdge = Edge<{ pulses: Pulse[] }, "pulse">;

// SMIL begin times are relative to the SVG's load, so each dot starts itself on mount.
function PulseDot({ path, pulse }: { path: string; pulse: Pulse }) {
  const motion = useRef<SVGAnimateMotionElement>(null);
  const fade = useRef<SVGAnimateElement>(null);
  useEffect(() => {
    motion.current?.beginElement();
    fade.current?.beginElement();
  }, []);
  return (
    <circle r={4} fill={pulse.color} opacity={0}>
      <animateMotion
        ref={motion}
        dur={`${PULSE_MS}ms`}
        begin="indefinite"
        fill="freeze"
        path={path}
        keyPoints={pulse.reverse ? "1;0" : "0;1"}
        keyTimes="0;1"
        calcMode="linear"
      />
      <animate
        ref={fade}
        attributeName="opacity"
        values="1;1;0"
        keyTimes="0;0.8;1"
        dur={`${PULSE_MS}ms`}
        begin="indefinite"
        fill="freeze"
      />
    </circle>
  );
}

function PulseEdge({ id, data, markerEnd, style, ...p }: EdgeProps<PulseFlowEdge>) {
  const [path] = getSmoothStepPath({ ...p, borderRadius: 0 });
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} />
      {data?.pulses.map((pulse) => <PulseDot key={pulse.id} path={path} pulse={pulse} />)}
    </>
  );
}

const nodeTypes = { term: TermNode };
const edgeTypes = { pulse: PulseEdge };

export function TranscriptPanel({ termId }: { termId: string }) {
  const t = useAtomValue(transcriptAtom(termId));
  const claudePid = useAtomValue(terminalStatusAtom)[termId]?.claudePid ?? null;
  const apply = useSetAtom(applyTailEventsAtom);
  const reset = useSetAtom(resetTranscriptAtom);
  const openFile = useSetAtom(openFileAtom);
  const [flow, setFlow] = useState<ReactFlowInstance<FlowNode> | null>(null);

  useEffect(() => window.claude.onTail((p) => p.termId === termId && apply(p)), [termId, apply]);

  // ponytail: keyed on claudePid, so a /clear inside the same claude keeps tailing the old session.
  useEffect(() => {
    if (!claudePid) return;
    reset(termId);
    void window.claude.tailStart(termId, claudePid);
    return () => void window.claude.tailStop(termId);
  }, [termId, claudePid, reset]);

  useEffect(() => {
    if (flow) requestAnimationFrame(() => void flow.fitView({ padding: 0.2, duration: 200 }));
  }, [flow, t.nodes.length]);

  const done = useMemo(() => new Set(t.done), [t.done]);
  const nodes = useMemo<FlowNode[]>(
    () =>
      t.nodes.map((n) => ({
        id: n.id,
        type: "term",
        position: { x: n.x, y: n.y },
        data: { node: n },
        style: done.has(n.id) ? { opacity: 0.45 } : undefined,
      })),
    [t.nodes, done],
  );
  const edges = useMemo<PulseFlowEdge[]>(() => {
    const color = "var(--theme-fg-muted)";
    return t.edges.map((e) => ({
      id: e.id,
      source: e.from,
      target: e.to,
      type: "pulse",
      data: { pulses: t.pulses.filter((p) => p.edgeId === e.id) },
      style: { stroke: color, strokeWidth: 1.25 },
      markerEnd: { type: MarkerType.ArrowClosed, color },
    }));
  }, [t.edges, t.pulses]);

  if (!claudePid && t.nodes.length <= 1)
    return (
      <div className="h-full flex items-center justify-center text-xs" style={{ color: "var(--theme-fg-muted)" }}>
        No claude running in this terminal
      </div>
    );

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      nodesDraggable={false}
      nodesConnectable={false}
      deleteKeyCode={null}
      onNodeClick={(_, n) => n.data.node.file && void openFile(n.data.node.file)}
      onInit={setFlow}
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} gap={GRID} color="var(--theme-fg-muted)" size={0.8} />
    </ReactFlow>
  );
}
