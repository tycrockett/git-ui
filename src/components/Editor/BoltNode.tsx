import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { useSetAtom } from "jotai";
import { Prose } from "./OntologyProse";
import { TYPE_ICONS } from "./boltIcons";
import { TYPE_LABELS, type Component } from "../../services/ontology/types";
import { MAX_CARD_REFS, hiddenCount } from "../../services/ontology/text";
import { openCodeRefAtom } from "../../stores/ontologyStore";
import type { FileChange } from "../../services/git/gitStatusOperations";

export type ComponentNodeData = {
  component: Component;
  change: FileChange | null;
  dimmed: boolean;
  highlighted: boolean;
  containerName: string | null;
};

export type ComponentNode = Node<ComponentNodeData, "boltNode">;

const refLabel = (ref: { path: string; line?: number; symbol?: string }) =>
  ref.symbol ?? `${ref.path.split("/").pop()}${ref.line ? `:${ref.line}` : ""}`;

export const BoltNode = memo(({ data, selected }: NodeProps<ComponentNode>) => {
  const { component, change, dimmed, highlighted } = data;
  const openRef = useSetAtom(openCodeRefAtom);
  const Icon = TYPE_ICONS[component.type];
  const refs = component.codeReferences.slice(0, MAX_CARD_REFS);
  const more = hiddenCount(component.codeReferences, MAX_CARD_REFS);

  return (
    <div
      className="bolt-card px-2 py-1.5 text-left"
      data-hint-group="bolt-node"
      data-state={component.state}
      data-change={change ?? undefined}
      data-selected={selected ? "" : undefined}
      data-highlighted={highlighted ? "" : undefined}
      style={{ opacity: dimmed ? 0.3 : 1, color: "var(--theme-fg)" }}
    >
      <Handle type="target" position={Position.Top} />
      <div className="flex items-start gap-1.5">
        <Icon size={13} weight="bold" className="flex-shrink-0 mt-[2px]" style={{ color: "var(--theme-accent)" }} />
        <div className="text-[11px] font-semibold leading-tight break-words">{component.name}</div>
      </div>

      <div className="flex flex-wrap items-center gap-1 mt-1">
        <span className="bolt-chip">{TYPE_LABELS[component.type]}</span>
        <span className="bolt-chip">{component.state}</span>
      </div>

      {component.description && (
        <div className="text-[10px] leading-[14px] mt-1" style={{ color: "var(--theme-fg-muted)" }}>
          <Prose text={component.description} />
        </div>
      )}

      {refs.length > 0 && (
        <div
          className="mt-1 pt-1 flex flex-col gap-[1px]"
          style={{ borderTop: "1px solid var(--theme-border-subtle)" }}
        >
          {refs.map((ref, i) => (
            <button
              key={`${ref.path}:${ref.line ?? ""}:${i}`}
              data-hint-group="bolt-card"
              onClick={(e) => {
                e.stopPropagation();
                openRef({ ref });
              }}
              className="font-mono text-[9px] text-left truncate cursor-pointer hover:underline"
              style={{ color: "var(--theme-fg-faint)" }}
              title={`${ref.path}${ref.line ? `:${ref.line}` : ""}`}
            >
              {refLabel(ref)}
            </button>
          ))}
          {more > 0 && (
            <span className="text-[9px]" style={{ color: "var(--theme-fg-faint)" }}>
              +{more} more
            </span>
          )}
        </div>
      )}
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
});

BoltNode.displayName = "BoltNode";
