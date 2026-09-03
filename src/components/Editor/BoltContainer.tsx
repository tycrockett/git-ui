import { memo } from "react";
import { Handle, Position, useReactFlow, type Node, type NodeProps } from "@xyflow/react";
import { useSetAtom } from "jotai";
import { CaretDown, CaretRight } from "@phosphor-icons/react";
import { Prose } from "./OntologyProse";
import { ROLE_ICONS } from "./boltIcons";
import type { Role } from "../../services/ontology/role";
import { MAX_CARD_PORTS, hiddenCount } from "../../services/ontology/text";
import type { Container, Port } from "../../services/ontology/types";
import { toggleExpandedAtom } from "../../stores/ontologyStore";

export type ContainerNodeData = {
  role: Role | "mixed";
  hull: string | null;
  container: Container;
  expanded: boolean;
  inside: number;
  dimmed: boolean;
  highlighted: boolean;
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
  const { container, expanded, inside, dimmed, highlighted, role, hull } = data;
  const toggle = useSetAtom(toggleExpandedAtom);
  const { fitView } = useReactFlow();
  const inPorts = container.ports.filter((p) => p.direction === "in");
  const outPorts = container.ports.filter((p) => p.direction === "out");
  const cap = expanded ? container.ports.length : MAX_CARD_PORTS;
  const Caret = expanded ? CaretDown : CaretRight;
  const Icon = ROLE_ICONS[role] ?? ROLE_ICONS.mixed;

  return (
    <div
      className="bolt-box bolt-obj flex flex-col"
      data-hint-group="bolt-node"
      data-role={role}
      data-shape="region"
      data-expanded={expanded ? "" : undefined}
      data-state={container.state}
      data-selected={selected ? "" : undefined}
      data-highlighted={highlighted ? "" : undefined}
      style={{
        width: expanded ? "100%" : 240,
        opacity: dimmed ? 0.35 : 1,
        color: "var(--theme-fg)",
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        toggle(container.id);
      }}
    >
      {/* The territory, traced from where the members actually landed. It paints
          behind them: an expanded container already sits at a lower zIndex. */}
      {expanded && hull && (
        <svg className="bolt-hull-layer" aria-hidden="true">
          <path className="bolt-hull" d={hull} />
        </svg>
      )}

      <Handle id="in" type="target" position={Position.Top} />

      <div className="bolt-region-head flex items-start gap-2 px-2 py-2">
        {/* Entering a region frames it. Panning to a district you opened is what
            makes this feel like going deeper rather than scrolling a whiteboard. */}
        <button
          className="bolt-disc bolt-disc-lg cursor-pointer"
          data-hint-group="bolt-card"
          title={expanded ? role : `Enter ${container.name}`}
          onClick={(e) => {
            e.stopPropagation();
            if (!expanded) toggle(container.id);
            requestAnimationFrame(() =>
              void fitView({ nodes: [{ id: container.id }], padding: 0.25, duration: 400 }),
            );
          }}
        >
          <Icon size={32} weight="duotone" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="bolt-region-name truncate">{container.name}</div>
          {container.purpose && (
            <div className="bolt-purpose">
              <Prose text={container.purpose} />
            </div>
          )}
        </div>
        <button
          data-hint-group="bolt-card"
          onClick={(e) => {
            e.stopPropagation();
            toggle(container.id);
          }}
          className="bolt-caret flex-shrink-0 cursor-pointer"
          style={{ color: "var(--theme-fg-muted)" }}
          title={expanded ? "Collapse" : `Open ${inside} inside`}
        >
          <Caret size={12} weight="bold" />
        </button>
        <span className="bolt-dot flex-shrink-0" data-state={container.state} title={container.state} />
      </div>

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
      {!expanded && inside > 0 && (
        <div className="bolt-pips px-2 pb-1.5">
          {Array.from({ length: Math.min(inside, 24) }).map((_, i) => (
            <span key={i} className="bolt-pip" />
          ))}
        </div>
      )}

      <Handle id="out" type="source" position={Position.Bottom} />
    </div>
  );
});

BoltContainer.displayName = "BoltContainer";
