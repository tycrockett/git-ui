import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { FlowNode } from "../../stores/orchestratorStore";

const FORGE_FONT = "'Cinzel', serif";

function StepNodeComponent({ data, selected }: NodeProps<FlowNode>) {
  return (
    <div
      style={{
        background: "var(--theme-bg-surface)",
        border: `1px solid ${selected ? "var(--theme-accent)" : "var(--theme-border)"}`,
        borderLeft: "3px solid var(--theme-accent)",
        borderRadius: 6,
        padding: "8px 12px",
        minWidth: 150,
        maxWidth: 240,
        transition: "border-color 200ms ease",
      }}
    >
      <Handle
        type="target"
        position={Position.Top}
        style={{ background: "var(--theme-border)", width: 6, height: 6, border: "none" }}
      />
      <div
        className="text-xs font-medium truncate"
        style={{ color: "var(--theme-fg)", fontFamily: FORGE_FONT, letterSpacing: "0.04em" }}
      >
        {data.label}
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        style={{ background: "var(--theme-border)", width: 6, height: 6, border: "none" }}
      />
    </div>
  );
}

export const StepNode = memo(StepNodeComponent);
