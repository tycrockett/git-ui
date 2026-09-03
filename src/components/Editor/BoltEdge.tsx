import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from "@xyflow/react";
import type { LifecycleState } from "../../services/ontology/types";

export type BoltEdgeData = {
  label: string;
  state: LifecycleState;
  // Set when something is selected: this edge touches it, or it does not.
  lit?: boolean;
  faded?: boolean;
  // Proximity and containment carry the relationship from far off; the words only
  // earn their room up close, or on the thing you just picked.
  showLabel?: boolean;
};
export type BoltEdgeType = Edge<BoltEdgeData, "boltEdge">;

export function BoltEdgeView({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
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
  const lit = !!data?.lit || !!selected;

  return (
    <>
      <BaseEdge
        path={path}
        style={{
          strokeDasharray: proposed ? "4 3" : undefined,
          stroke: lit ? "var(--theme-accent)" : undefined,
          strokeWidth: lit ? 1.75 : undefined,
          opacity: data?.faded ? 0.12 : lit ? 1 : proposed ? 0.5 : 0.62,
        }}
      />
      {data?.label && (data.showLabel || lit) && (
        <EdgeLabelRenderer>
          <div
            className="bolt-edge-label"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              opacity: data.faded ? 0.2 : 1,
              color: lit ? "var(--theme-accent)" : undefined,
            }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
