import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { GitFileStatus } from "../../services/importGraph";

export type FileNodeData = {
  label: string;
  filePath: string;
  extension: string;
  gitStatus: GitFileStatus;
  exportCount: number;
  importCount: number;
  isSelected: boolean;
  isDimmed: boolean;
  [key: string]: unknown;
};

const STATUS_COLORS: Record<GitFileStatus, string> = {
  unmodified: "var(--theme-fg-faint)",
  modified: "var(--theme-gutter-modified)",
  added: "var(--theme-gutter-added)",
  deleted: "var(--theme-gutter-deleted)",
  untracked: "var(--theme-accent)",
  renamed: "var(--theme-gutter-modified)",
};

const STATUS_LABELS: Record<GitFileStatus, string> = {
  unmodified: "",
  modified: "M",
  added: "A",
  deleted: "D",
  untracked: "U",
  renamed: "R",
};

function FileNodeComponent({ data }: NodeProps) {
  const d = data as unknown as FileNodeData;
  const statusColor = STATUS_COLORS[d.gitStatus];
  const statusLabel = STATUS_LABELS[d.gitStatus];

  return (
    <div
      style={{
        background: "var(--theme-bg-surface)",
        border: `1px solid ${d.isSelected ? "var(--theme-accent)" : "var(--theme-border)"}`,
        borderLeft: `3px solid ${statusColor}`,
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
          className="text-xs font-medium truncate flex-1"
          style={{ color: "var(--theme-fg)" }}
        >
          {d.label}
        </span>
        {statusLabel && (
          <span
            className="text-[10px] font-bold px-1 rounded flex-shrink-0"
            style={{ color: statusColor }}
          >
            {statusLabel}
          </span>
        )}
      </div>
      <div
        className="text-[10px] truncate mt-0.5"
        style={{ color: "var(--theme-fg-faint)" }}
      >
        {d.filePath}
      </div>
      {(d.exportCount > 0 || d.importCount > 0) && (
        <div className="flex gap-2 mt-1 text-[10px]" style={{ color: "var(--theme-fg-muted)" }}>
          {d.exportCount > 0 && <span>{d.exportCount} exports</span>}
          {d.importCount > 0 && <span>{d.importCount} imports</span>}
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

export const FileNode = memo(FileNodeComponent);
