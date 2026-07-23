import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { FlowNode } from "../../stores/orchestratorStore";

const FORGE_FONT = "'Cinzel', serif";

function OrchestratorNodeComponent({ data, selected, type }: NodeProps<FlowNode>) {
  const isControl = type === "loop" || type === "branch";
  const accent = isControl ? "var(--theme-fg-muted)" : "var(--theme-accent)";
  const attached = data.blockIds.length + data.tools.length;

  return (
    <div
      style={{
        background: "var(--theme-bg-surface)",
        border: `1px solid ${selected ? "var(--theme-accent)" : "var(--theme-border)"}`,
        borderLeft: `3px solid ${accent}`,
        borderRadius: isControl ? 14 : 6,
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
      {isControl && (
        <div
          className="text-[9px] font-bold uppercase tracking-wide mb-0.5"
          style={{ color: "var(--theme-fg-faint)", fontFamily: FORGE_FONT }}
        >
          {type}
        </div>
      )}
      <div
        className="text-xs font-medium truncate"
        style={{ color: "var(--theme-fg)", fontFamily: FORGE_FONT, letterSpacing: "0.04em" }}
      >
        {data.label}
      </div>
      {!isControl && attached > 0 && (
        <div className="text-[10px] mt-0.5" style={{ color: "var(--theme-fg-faint)" }}>
          {attached} attached
        </div>
      )}
      <Handle
        type="source"
        position={Position.Bottom}
        style={{ background: "var(--theme-border)", width: 6, height: 6, border: "none" }}
      />
    </div>
  );
}

export const OrchestratorNode = memo(OrchestratorNodeComponent);
