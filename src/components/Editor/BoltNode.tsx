import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { useSetAtom } from "jotai";
import { Prose } from "./OntologyProse";
import { TYPE_ICONS } from "./boltIcons";
import { TYPE_LABELS, type Component } from "../../services/ontology/types";
import { TYPE_MARK, tierOfType } from "../../services/ontology/marks";
import type { Role } from "../../services/ontology/role";
import { MAX_CARD_REFS, hiddenCount, nodeText } from "../../services/ontology/text";
import { openCodeRefAtom } from "../../stores/ontologyStore";
import type { FileChange } from "../../services/git/gitStatusOperations";

export type ComponentNodeData = {
  component: Component;
  change: FileChange | null;
  dimmed: boolean;
  highlighted: boolean;
  role: Role;
};

export type ComponentNode = Node<ComponentNodeData, "boltNode">;

const refLabel = (ref: { path: string; line?: number; symbol?: string }) =>
  ref.symbol ?? `${ref.path.split("/").pop()}${ref.line ? `:${ref.line}` : ""}`;

function RefButton({
  ref_,
  onOpen,
}: {
  ref_: { path: string; line?: number; symbol?: string };
  onOpen: (arg: { ref: { path: string; line?: number; symbol?: string } }) => void;
}) {
  return (
    <button
      data-hint-group="bolt-card"
      onClick={(e) => {
        e.stopPropagation();
        onOpen({ ref: ref_ });
      }}
      className="font-mono text-[9px] text-left truncate cursor-pointer hover:underline"
      style={{ color: "var(--theme-fg-faint)" }}
      title={`${ref_.path}${ref_.line ? `:${ref_.line}` : ""}`}
    >
      {refLabel(ref_)}
    </button>
  );
}

export const BoltNode = memo(({ data, selected }: NodeProps<ComponentNode>) => {
  const { component, change, dimmed, highlighted, role } = data;
  const openRef = useSetAtom(openCodeRefAtom);
  const Icon = TYPE_ICONS[component.type];
  const { title, identity, purpose } = nodeText(component);
  const refs = component.codeReferences.slice(0, MAX_CARD_REFS);
  const more = hiddenCount(component.codeReferences, MAX_CARD_REFS);
  // The card's own zoom tier: when to stop being a pip and start being an object.
  const lod = tierOfType(component.type, !!component.parentId);

  return (
    <div
      className="bolt-card bolt-obj px-2 py-2 text-left"
      data-hint-group="bolt-node"
      data-role={role}
      data-shape={TYPE_MARK[component.type].shape}
      data-lod={lod}
      data-state={component.state}
      data-change={change ?? undefined}
      data-selected={selected ? "" : undefined}
      data-highlighted={highlighted ? "" : undefined}
      style={{ opacity: dimmed ? 0.3 : 1, color: "var(--theme-fg)" }}
    >
      <Handle type="target" position={Position.Top} />

      <div className="flex items-start gap-2">
        <div className="bolt-disc" title={TYPE_LABELS[component.type]}>
          <Icon size={26} weight="duotone" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="bolt-title">{title}</div>
          {identity && (
            <div className="bolt-identity" title={identity}>
              {identity}
            </div>
          )}
        </div>
        <span className="bolt-dot flex-shrink-0" data-state={component.state} title={component.state} />
      </div>

      {purpose && (
        <div className="bolt-purpose mt-1.5">
          <Prose text={purpose} />
        </div>
      )}

      {refs.length > 0 && (
        <div className="bolt-refs mt-1.5 pt-1 flex flex-col gap-[1px]">
          <RefButton ref_={refs[0]} onOpen={openRef} />
        </div>
      )}

      {(refs.length > 1 || more > 0) && (
        <div className="bolt-deep">
          {refs.slice(1).map((ref, i) => (
            <RefButton key={`${ref.path}:${ref.line ?? ""}:${i}`} ref_={ref} onOpen={openRef} />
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
