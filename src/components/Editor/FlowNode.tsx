import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Check } from "@phosphor-icons/react";

export type FlowNodeData = {
  index: number;
  label: string;
  description?: string;
  files: string[];
  isViewed: boolean;
  isSelected: boolean;
  isDimmed: boolean;
  change: "new" | "changed" | null;
  [key: string]: unknown;
};

// Basenames only: a 220px card can't hold a path, and the sidebar already shows
// the full one. Enough of them to see the shape of the step, not all of them.
export const MAX_NODE_FILES = 4;

const CHANGE_COLOR = {
  new: "var(--theme-success)",
  changed: "var(--theme-warning)",
} as const;

function basename(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? p : p.slice(i + 1);
}

function FlowNodeComponent({ data }: NodeProps) {
  const d = data as unknown as FlowNodeData;
  const edge = d.isSelected ? "var(--theme-accent)" : "var(--theme-border)";

  return (
    <div
      style={{
        background: "var(--theme-bg-surface)",
        // All longhands: a `border` shorthand would wipe the change stripe on every
        // selection flip, since React only reapplies the properties that changed.
        borderStyle: "solid",
        borderWidth: d.change ? "1px 1px 1px 3px" : "1px",
        borderColor: d.change ? `${edge} ${edge} ${edge} ${CHANGE_COLOR[d.change]}` : edge,
        borderRadius: 6,
        padding: d.change ? "8px 10px 8px 8px" : "8px 10px",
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
        {d.isViewed ? (
          <Check size={10} weight="bold" className="flex-shrink-0 self-center" style={{ color: "var(--theme-fg-faint)" }} />
        ) : (
          <span
            className="text-[9px] font-bold flex-shrink-0 tabular-nums"
            style={{ color: "var(--theme-accent)" }}
          >
            {d.index}
          </span>
        )}
        <span
          className="text-xs font-medium leading-snug"
          style={{ color: d.isViewed ? "var(--theme-fg-muted)" : "var(--theme-fg)" }}
        >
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
      {d.files.length > 0 && (
        <div className="flex flex-col mt-1.5" style={{ color: "var(--theme-fg-faint)" }}>
          {d.files.slice(0, MAX_NODE_FILES).map((file) => (
            <span key={file} className="text-[9px] truncate leading-tight" title={file}>
              {basename(file)}
            </span>
          ))}
          {d.files.length > MAX_NODE_FILES && (
            <span className="text-[9px] leading-tight">
              +{d.files.length - MAX_NODE_FILES} more
            </span>
          )}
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
