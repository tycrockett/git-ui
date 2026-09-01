import { memo } from "react";
import { useSetAtom } from "jotai";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
} from "@xyflow/react";
import { X, Plus } from "@phosphor-icons/react";
import { toggleDraftEdgeAtom, type EdgeMark } from "../../stores/flowStore";

export type FlowEdgeData = {
  mark: EdgeMark;
  isHighlighted: boolean;
  // The wire the work is crossing: source done, target not.
  live?: boolean;
  [key: string]: unknown;
};

const MARK_COLOR = {
  added: "var(--theme-gutter-added)",
  removed: "var(--theme-gutter-deleted)",
} as const;

function FlowEdgeComponent({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps) {
  const d = (data ?? {}) as FlowEdgeData;
  const toggle = useSetAtom(toggleDraftEdgeAtom);

  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });

  // A node-selection highlight outranks the diff: it answers "what am I looking
  // at", which the user asked more recently than "what did I change".
  const stroke = d.isHighlighted
    ? "var(--theme-accent)"
    : d.mark
      ? MARK_COLOR[d.mark]
      : "var(--theme-fg-faint)";
  const removed = d.mark === "removed";

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        style={{
          stroke,
          strokeWidth: d.isHighlighted || d.mark ? 2 : 1.5,
          opacity: d.isHighlighted || d.mark ? 1 : 0.6,
          strokeDasharray: removed ? "5 4" : undefined,
        }}
        markerEnd={`url(#${removed ? "flow-arrow-removed" : d.mark === "added" ? "flow-arrow-added" : d.isHighlighted ? "flow-arrow-on" : "flow-arrow"})`}
      />
      {/* An overlay rather than a dash on the wire itself: a marked wire already
          spends its dasharray saying it was cut. */}
      {d.live && !d.mark && <path className="flow-edge-spark" d={path} />}
      <EdgeLabelRenderer>
        <button
          // nopan so the click lands on the button rather than starting a canvas drag.
          className="nodrag nopan flow-edge-button"
          onClick={(e) => {
            e.stopPropagation();
            toggle({ source, target });
          }}
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            borderColor: stroke,
            color: stroke,
            // A marked wire keeps its button visible: it is the only way back.
            opacity: d.mark ? 1 : undefined,
          }}
          title={removed ? "Put this connection back" : "Mark this connection for removal"}
        >
          {removed ? <Plus size={9} weight="bold" /> : <X size={9} weight="bold" />}
        </button>
      </EdgeLabelRenderer>
    </>
  );
}

export const FlowEdge = memo(FlowEdgeComponent);

// One marker def per colour. React Flow renders edges into a shared <svg>, so the
// defs only have to exist once on the canvas for every edge to reference them.
export function FlowEdgeMarkers() {
  return (
    <svg style={{ position: "absolute", width: 0, height: 0 }}>
      <defs>
        {[
          ["flow-arrow", "var(--theme-fg-faint)"],
          ["flow-arrow-on", "var(--theme-accent)"],
          ["flow-arrow-added", "var(--theme-gutter-added)"],
          ["flow-arrow-removed", "var(--theme-gutter-deleted)"],
        ].map(([markerId, color]) => (
          <marker
            key={markerId}
            id={markerId}
            markerWidth={15}
            markerHeight={15}
            viewBox="-10 -10 20 20"
            markerUnits="strokeWidth"
            orient="auto-start-reverse"
            refX={0}
            refY={0}
          >
            <polyline
              points="-5,-4 0,0 -5,4"
              stroke={color}
              fill={color}
              strokeWidth={1}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </marker>
        ))}
      </defs>
    </svg>
  );
}
