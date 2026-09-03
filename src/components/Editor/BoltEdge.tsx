import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from "@xyflow/react";
import type { LifecycleState } from "../../services/ontology/types";

export type BoltEdgeData = { label: string; state: LifecycleState; lit: boolean };
export type BoltEdgeType = Edge<BoltEdgeData, "boltEdge">;

export function BoltEdgeView({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
  selected,
}: EdgeProps<BoltEdgeType>) {
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  // A proposed interaction is drawn as the guess it is, the same way a proposed node
  // is: the edge and the thing it connects must not disagree about what is real yet.
  const proposed = data?.state === "proposed";
  const lit = !!data?.lit || selected;

  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        style={{
          strokeDasharray: proposed ? "4 3" : undefined,
          stroke: selected ? "var(--theme-accent)" : undefined,
          opacity: proposed ? 0.7 : undefined,
        }}
      />
      {/* An edge only says what it is when you are asking about it, or standing close
          enough to read it. The rest of the time it is a line. */}
      {data?.label && (
        <EdgeLabelRenderer>
          <div
            className="bolt-edge-label"
            data-lit={lit ? "" : undefined}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
