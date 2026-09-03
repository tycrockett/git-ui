import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { useSetAtom } from "jotai";
import { CaretDown, CaretRight } from "@phosphor-icons/react";
import { Prose } from "./OntologyProse";
import { MAX_CARD_PORTS, firstSentence, hiddenCount } from "../../services/ontology/text";
import { tierRank, type Tier } from "../../services/ontology/tiers";
import type { Container, Port } from "../../services/ontology/types";
import { toggleExpandedAtom } from "../../stores/ontologyStore";

export type ContainerNodeData = {
  container: Container;
  expanded: boolean;
  inside: number;
  dimmed: boolean;
  highlighted: boolean;
  tier: Tier;
};

export type ContainerNode = Node<ContainerNodeData, "boltContainer">;

// A port pin sits inside the row that names it, so React Flow measures the handle
// off the label's own box and the wire lands exactly where the name is.
function PortRow({ port, align }: { port: Port; align: "left" | "right" }) {
  return (
    <div
      className={`relative flex items-center text-[9px] leading-[13px] ${align === "right" ? "justify-end" : ""}`}
      style={{ color: "var(--theme-fg-faint)" }}
      title={port.description ?? port.name}
    >
      <Handle
        id={port.id}
        type={port.direction === "in" ? "target" : "source"}
        position={align === "left" ? Position.Left : Position.Right}
        className="bolt-port"
        style={{ position: "absolute", [align]: -11, top: "50%" }}
      />
      <span className="truncate">{port.name}</span>
    </div>
  );
}

export const BoltContainer = memo(({ data, selected }: NodeProps<ContainerNode>) => {
  const { container, expanded, inside, dimmed, highlighted, tier } = data;
  // From far back a district is a territory label, not a card title.
  const far = tierRank(tier) <= tierRank("district");
  const toggle = useSetAtom(toggleExpandedAtom);
  const inPorts = container.ports.filter((p) => p.direction === "in");
  const outPorts = container.ports.filter((p) => p.direction === "out");
  const cap = expanded ? container.ports.length : MAX_CARD_PORTS;
  const Caret = expanded ? CaretDown : CaretRight;

  return (
    <div
      className="bolt-box flex flex-col"
      data-hint-group="bolt-node"
      data-state={container.state}
      data-selected={selected ? "" : undefined}
      data-highlighted={highlighted ? "" : undefined}
      style={{
        width: expanded ? "100%" : 240,
        opacity: dimmed ? 0.2 : 1,
        color: "var(--theme-fg)",
      }}
    >
      <Handle id="in" type="target" position={Position.Top} />

      <div
        className="flex items-center gap-1 px-2 py-1"
        style={{ borderBottom: expanded ? "1px solid var(--theme-border-subtle)" : undefined }}
      >
        <button
          data-hint-group="bolt-card"
          onClick={(e) => {
            e.stopPropagation();
            toggle(container.id);
          }}
          className="flex-shrink-0 cursor-pointer"
          style={{ color: "var(--theme-fg-muted)" }}
          title={expanded ? "Collapse" : `Open ${inside} inside`}
        >
          <Caret size={11} weight="bold" />
        </button>
        <div
          className="font-semibold leading-tight truncate flex-1"
          style={{ fontSize: far ? 13 : 11, letterSpacing: far ? "0.01em" : undefined }}
        >
          {container.name}
        </div>
        {!far && <span className="bolt-chip">{container.state}</span>}
        {inside > 0 && <span className="bolt-chip">{inside} inside</span>}
      </div>

      {container.purpose && (
        <div
          className={`px-2 pt-1 text-[10px] leading-[14px] ${expanded ? "truncate" : ""}`}
          style={{ color: "var(--theme-fg-muted)" }}
        >
          {far || expanded ? firstSentence(container.purpose) : <Prose text={container.purpose} />}
        </div>
      )}

      {container.ports.length > 0 && (
        <div className="grid grid-cols-2 gap-x-3 px-2 py-1.5">
          <div className="flex flex-col gap-[2px] min-w-0">
            {inPorts.slice(0, cap).map((port) => (
              <PortRow key={port.id} port={port} align="left" />
            ))}
          </div>
          <div className="flex flex-col gap-[2px] min-w-0">
            {outPorts.slice(0, cap).map((port) => (
              <PortRow key={port.id} port={port} align="right" />
            ))}
          </div>
        </div>
      )}
      {!expanded && hiddenCount(container.ports, cap) > 0 && (
        <div className="px-2 pb-1 text-[9px]" style={{ color: "var(--theme-fg-faint)" }}>
          +{hiddenCount(container.ports, cap)} more ports
        </div>
      )}

      <Handle id="out" type="source" position={Position.Bottom} />
    </div>
  );
});

BoltContainer.displayName = "BoltContainer";
