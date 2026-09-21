import { useCallback, useMemo } from "react";
import {
  Background,
  Handle,
  Position,
  ReactFlow,
  type Edge as FlowEdge,
  type Node as FlowNode,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { computeHierarchicalLayout } from "../../services/graphLayout";
import type { Lane, Run, Step, Workflow } from "../../services/workflow/runner";

const KIND_COLOR: Record<Step["kind"], string> = {
  send: "var(--theme-accent)",
  judge: "#c084fc",
  fanout: "#2dd4bf",
  pause: "var(--theme-warning, #e5c07b)",
};

const LANE_COLOR: Record<Lane["state"], string> = {
  running: "var(--theme-success, #98c379)",
  blocked: "var(--theme-warning, #e5c07b)",
  done: "var(--theme-fg-faint)",
  gone: "#fb7185",
};

const summary = (step: Step): string => {
  if (step.kind === "send") return step.text;
  if (step.kind === "judge") return step.prompt;
  if (step.kind === "fanout") return `one lane per {${step.from}}`;
  return step.say;
};

type StepData = { step: Step; lanes: Lane[]; selected: boolean };

function StepNode({ data }: NodeProps) {
  const { step, lanes, selected } = data as unknown as StepData;
  const color = KIND_COLOR[step.kind];
  return (
    <div
      className="rounded-md px-2.5 py-2 text-[11px]"
      style={{
        width: 200,
        background: "var(--theme-bg)",
        border: `1px solid ${selected ? color : "var(--theme-border)"}`,
        boxShadow: lanes.some((l) => l.state === "running") ? `0 0 0 2px ${color}44` : "none",
      }}
    >
      <Handle type="target" position={Position.Top} style={{ background: "var(--theme-border)" }} />
      <div className="flex items-center gap-1.5">
        <span style={{ width: 6, height: 6, borderRadius: 999, background: color }} />
        <span style={{ color: "var(--theme-fg)" }}>{step.id}</span>
        <span className="ml-auto" style={{ color: "var(--theme-fg-faint)" }}>
          {step.kind}
        </span>
      </div>
      <div className="mt-1 truncate" style={{ color: "var(--theme-fg-muted)" }} title={summary(step)}>
        {summary(step)}
      </div>
      {lanes.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {lanes.map((l) => (
            <span
              key={l.branch}
              className="px-1 rounded"
              style={{ background: "var(--theme-bg-hover)", color: LANE_COLOR[l.state], fontSize: 10 }}
              title={`${l.branch} — ${l.state}`}
            >
              {l.branch}
            </span>
          ))}
        </div>
      )}
      <Handle type="source" position={Position.Bottom} style={{ background: "var(--theme-border)" }} />
    </div>
  );
}

const nodeTypes = { step: StepNode };

type Props = {
  workflow: Workflow;
  run: Run | null;
  editable: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (wf: Workflow) => void;
};

export function WorkflowCanvas({ workflow, run, editable, selectedId, onSelect, onChange }: Props) {
  const lanesByStep = useMemo(() => {
    const map: Record<string, Lane[]> = {};
    for (const lane of Object.values(run?.lanes ?? {})) (map[lane.cursor] ??= []).push(lane);
    return map;
  }, [run]);

  const edges: FlowEdge[] = useMemo(
    () =>
      workflow.edges.map((e, i) => ({
        id: `${e.from}->${e.to}:${i}`,
        source: e.from,
        target: e.to,
        label: e.when,
        animated: !!lanesByStep[e.from]?.some((l) => l.state === "running"),
        style: { stroke: "var(--theme-border)" },
        labelStyle: { fill: "var(--theme-fg-faint)", fontSize: 10 },
      })),
    [workflow.edges, lanesByStep],
  );

  const nodes: FlowNode[] = useMemo(() => {
    const raw: FlowNode[] = workflow.steps.map((step) => ({
      id: step.id,
      type: "step",
      position: workflow.positions?.[step.id] ?? { x: 0, y: 0 },
      draggable: editable,
      data: { step, lanes: lanesByStep[step.id] ?? [], selected: step.id === selectedId } as unknown as Record<string, unknown>,
    }));
    const placed = workflow.steps.every((s) => workflow.positions?.[s.id]);
    return placed ? raw : computeHierarchicalLayout(raw, edges, { width: 200, height: 84 });
  }, [workflow.steps, workflow.positions, lanesByStep, selectedId, editable, edges]);

  const onNodeDragStop = useCallback(
    (_e: unknown, node: FlowNode) => {
      if (!editable) return;
      onChange({ ...workflow, positions: { ...workflow.positions, [node.id]: node.position } });
    },
    [editable, onChange, workflow],
  );

  const onConnect = useCallback(
    (c: { source: string | null; target: string | null }) => {
      if (!editable || !c.source || !c.target) return;
      if (workflow.edges.some((e) => e.from === c.source && e.to === c.target)) return;
      onChange({ ...workflow, edges: [...workflow.edges, { from: c.source, to: c.target }] });
    },
    [editable, onChange, workflow],
  );

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodeClick={(_e, n) => onSelect(n.id)}
      onPaneClick={() => onSelect(null)}
      onNodeDragStop={onNodeDragStop}
      onConnect={onConnect}
      nodesConnectable={editable}
      fitView
      proOptions={{ hideAttribution: true }}
      style={{ background: "var(--theme-bg-secondary, var(--theme-bg))" }}
    >
      <Background color="var(--theme-border)" gap={18} />
    </ReactFlow>
  );
}
