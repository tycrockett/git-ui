import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { hexAlpha } from "../../services/vizGraph";

export type VizNodeData = {
  label: string;
  type: string;
  description?: string;
  color: string;
  outgoingCount: number;
  incomingCount: number;
  isSelected: boolean;
  isDimmed: boolean;
  [key: string]: unknown;
};

function VizNodeComponent({ data }: NodeProps) {
  const d = data as unknown as VizNodeData;
  const badgeBg = hexAlpha(d.color, 0.15) ?? "var(--theme-bg)";

  return (
    <div
      style={{
        background: "var(--theme-bg-surface)",
        border: `1px solid ${d.isSelected ? "var(--theme-accent)" : "var(--theme-border)"}`,
        borderLeft: `3px solid ${d.color}`,
        borderRadius: 6,
        padding: "8px 12px",
        opacity: d.isDimmed ? 0.15 : 1,
        minWidth: 160,
        maxWidth: 240,
        transition: "opacity 200ms ease, border-color 200ms ease",
        cursor: "pointer",
      }}
    >
      <Handle
        type="target"
        position={Position.Top}
        style={{ background: "var(--theme-border)", width: 6, height: 6, border: "none" }}
      />
      <div className="flex items-center gap-1.5">
        <span
          className="text-[9px] font-bold px-1 rounded flex-shrink-0 uppercase"
          style={{ background: badgeBg, color: d.color }}
        >
          {d.type}
        </span>
        <span
          className="text-xs font-medium truncate flex-1"
          style={{ color: "var(--theme-fg)" }}
        >
          {d.label}
        </span>
      </div>
      {d.description && (
        <div
          className="text-[10px] truncate mt-0.5"
          style={{ color: "var(--theme-fg-faint)" }}
        >
          {d.description}
        </div>
      )}
      {(d.outgoingCount > 0 || d.incomingCount > 0) && (
        <div className="flex gap-2 mt-1 text-[10px]" style={{ color: "var(--theme-fg-muted)" }}>
          {d.outgoingCount > 0 && <span>{d.outgoingCount} out</span>}
          {d.incomingCount > 0 && <span>{d.incomingCount} in</span>}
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

export const VizNode = memo(VizNodeComponent);
