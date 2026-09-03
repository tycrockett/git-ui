import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { useSetAtom } from "jotai";
import { TYPE_ICONS } from "./boltIcons";
import { TYPE_LABELS, type Component } from "../../services/ontology/types";
import { TYPE_FAMILY, TYPE_SHAPE, tierRank, type Tier } from "../../services/ontology/tiers";
import { MAX_CARD_REFS, firstSentence, hiddenCount } from "../../services/ontology/text";
import { openCodeRefAtom } from "../../stores/ontologyStore";
import type { FileChange } from "../../services/git/gitStatusOperations";

export type ComponentNodeData = {
  component: Component;
  change: FileChange | null;
  dimmed: boolean;
  highlighted: boolean;
  containerName: string | null;
  tier: Tier;
  // Something is drawn inside this one, so it is a place rather than an object.
  open: boolean;
  // prominence(), 0.22-1. Architectural weight, not a score.
  size: number;
};

export type ComponentNode = Node<ComponentNodeData, "boltNode">;

const refLabel = (ref: { path: string; line?: number; symbol?: string }) =>
  ref.symbol ?? `${ref.path.split("/").pop()}${ref.line ? `:${ref.line}` : ""}`;

// The silhouette carries the type, so the size has to stay proportional to what the
// thing is: a helper cannot be drawn as large as the service that owns it.
const silhouettePx = (component: Component, size: number) =>
  TYPE_SHAPE[component.type] === "dot" ? 13 : Math.round(20 + size * 48);

function Silhouette({
  component,
  change,
  px,
}: {
  component: Component;
  change?: FileChange | null;
  px: number;
}) {
  const Icon = TYPE_ICONS[component.type];
  const glyph = Math.max(10, Math.round(px * 0.46));
  return (
    <div
      className="bolt-silhouette"
      data-shape={TYPE_SHAPE[component.type]}
      data-family={TYPE_FAMILY[component.type]}
      data-state={component.state}
      data-change={change ?? undefined}
      style={{ "--bolt-size": `${px}px` } as React.CSSProperties}
    >
      {TYPE_SHAPE[component.type] !== "dot" && (
        <Icon size={glyph} weight={glyph >= 17 ? "duotone" : "bold"} />
      )}
    </div>
  );
}

// What this thing is called in the code, once you are close enough for that to be the
// question. `updateOrCreatePull` reads as a decision from across the map and as a
// symbol from here.
function exactIdentity(component: Component): string | null {
  const symbol = component.codeReferences.find((ref) => ref.symbol)?.symbol;
  if (!symbol) return null;
  return component.type === "function" && !symbol.includes("(") ? `${symbol}()` : symbol;
}

export const BoltNode = memo(({ data, selected }: NodeProps<ComponentNode>) => {
  const { component, change, dimmed, highlighted, tier, open, size } = data;
  const openRef = useSetAtom(openCodeRefAtom);
  const deep = tierRank(tier) >= tierRank("implementation");

  // An opened landmark is a frame the user is standing in: React Flow lays its
  // contents out inside this box, so it must not draw anything over them.
  if (open) {
    const Icon = TYPE_ICONS[component.type];
    return (
      <div
        className="bolt-open"
        data-hint-group="bolt-node"
        data-family={TYPE_FAMILY[component.type]}
        data-state={component.state}
        data-selected={selected ? "" : undefined}
        data-highlighted={highlighted ? "" : undefined}
        style={{ opacity: dimmed ? 0.22 : 1 }}
      >
        <Handle type="target" position={Position.Top} />
        <div className="bolt-open-header">
          <Icon size={15} weight="duotone" style={{ color: "var(--bolt-ink)", flexShrink: 0 }} />
          <div className="text-[12px] font-semibold leading-tight truncate flex-1" style={{ color: "var(--theme-fg)" }}>
            {component.name}
          </div>
          <span className="bolt-chip">{TYPE_LABELS[component.type]}</span>
        </div>
        <Handle type="source" position={Position.Bottom} />
      </div>
    );
  }

  const identity = deep ? exactIdentity(component) : null;
  const sub = deep
    ? null
    : tierRank(tier) >= tierRank("building")
      ? TYPE_LABELS[component.type]
      : firstSentence(component.description) || TYPE_LABELS[component.type];
  const refs = deep ? component.codeReferences.slice(0, MAX_CARD_REFS) : [];
  const more = deep ? hiddenCount(component.codeReferences, MAX_CARD_REFS) : 0;

  return (
    <div
      className="bolt-landmark"
      data-hint-group="bolt-node"
      data-selected={selected ? "" : undefined}
      data-highlighted={highlighted ? "" : undefined}
      style={{ opacity: dimmed ? 0.22 : 1 }}
    >
      <Handle type="target" position={Position.Top} />
      <Silhouette component={component} change={change} px={silhouettePx(component, size)} />
      <div className="bolt-landmark-name">{component.name}</div>
      {sub && <div className="bolt-landmark-sub">{sub}</div>}
      {identity && (
        <div className="font-mono text-[9px] leading-[12px] text-center" style={{ color: "var(--theme-fg-muted)" }}>
          {identity}
        </div>
      )}
      {refs.length > 0 && (
        <div className="flex flex-col items-center gap-[1px]">
          {refs.map((ref, i) => (
            <button
              key={`${ref.path}:${ref.line ?? ""}:${i}`}
              data-hint-group="bolt-card"
              onClick={(e) => {
                e.stopPropagation();
                openRef({ ref });
              }}
              className="font-mono text-[9px] max-w-[160px] truncate cursor-pointer hover:underline"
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
