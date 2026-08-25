import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";

export type FlowNodeData = {
  index: number;
  label: string;
  description?: string;
  fileCount: number;
  isSelected: boolean;
  isDimmed: boolean;
  [key: string]: unknown;
};

function FlowNodeComponent({ data }: NodeProps) {
  const d = data as unknown as FlowNodeData;

  return (
    <div
      style={{
        background: "var(--theme-bg-surface)",
        border: `1px solid ${d.isSelected ? "var(--theme-accent)" : "var(--theme-border)"}`,
        borderRadius: 6,
        padding: "8px 10px",
        opacity: d.isDimmed ? 0.35 : 1,
        width: 220,
        transition: "opacity 200ms ease, border-color 200ms ease",
        cursor: "pointer",
      }}
    >
      <Handle
        type="target"
        position={Position.Top}
        style={{ background: "var(--theme-border)", width: 6, height: 6, border: "none" }}
      />
      <div className="flex items-baseline gap-1.5">
        <span
          className="text-[9px] font-bold flex-shrink-0 tabular-nums"
          style={{ color: "var(--theme-accent)" }}
        >
          {d.index}
        </span>
        <span className="text-xs font-medium leading-snug" style={{ color: "var(--theme-fg)" }}>
          {d.label}
        </span>
      </div>
      {d.description && (
        <div
          className="text-[10px] leading-snug mt-1"
          style={{ color: "var(--theme-fg-muted)" }}
        >
          {d.description}
        </div>
      )}
      {d.fileCount > 0 && (
        <div className="text-[9px] mt-1" style={{ color: "var(--theme-fg-faint)" }}>
          {d.fileCount} {d.fileCount === 1 ? "file" : "files"}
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

export const FlowNode = memo(FlowNodeComponent);
