import { useAtomValue, useSetAtom } from "jotai";
import { discoveredBlocksAtom, blocksLoadingAtom, blocksErrorAtom } from "../../stores/buildSdkStore";
import {
  BUILTIN_TOOLS,
  NODE_SEED_MIME,
  addNodeAtom,
  type NodeSeed,
} from "../../stores/orchestratorStore";
import type { DiscoveredBlocks } from "../../services/agentBlocks";
import { ArrowsClockwise, Wrench, ArrowsCounterClockwise } from "@phosphor-icons/react";

const FORGE_FONT = "'Cinzel', serif";
const labelStyle = { color: "var(--theme-fg-faint)", fontFamily: FORGE_FONT };

const BLOCK_GROUPS: { key: keyof DiscoveredBlocks; label: string }[] = [
  { key: "skills", label: "Skills" },
  { key: "subagents", label: "Subagents" },
  { key: "commands", label: "Commands" },
  { key: "mcp", label: "MCP Servers" },
];

const CONTROL_SEEDS: { seed: NodeSeed; icon: React.ReactNode }[] = [
  { seed: { type: "loop", label: "Loop" }, icon: <ArrowsClockwise size={13} /> },
  { seed: { type: "branch", label: "Branch" }, icon: <ArrowsCounterClockwise size={13} /> },
];

function PaletteItem({
  seed,
  label,
  tag,
  description,
  icon,
  onAdd,
}: {
  seed: NodeSeed;
  label: string;
  tag?: string;
  description?: string;
  icon?: React.ReactNode;
  onAdd: (seed: NodeSeed) => void;
}) {
  return (
    <button
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(NODE_SEED_MIME, JSON.stringify(seed));
        e.dataTransfer.effectAllowed = "copy";
      }}
      onClick={() => onAdd(seed)}
      title="Drag onto the canvas, or click to add"
      className="flex items-baseline gap-2 py-1 w-full text-left cursor-grab active:cursor-grabbing"
      style={{ color: "var(--theme-fg)" }}
    >
      {icon && <span className="flex-shrink-0 self-center" style={{ color: "var(--theme-fg-faint)" }}>{icon}</span>}
      <span className="font-medium text-sm truncate">{label}</span>
      {tag && (
        <span
          className="text-[10px] uppercase tracking-wide px-1 rounded flex-shrink-0"
          style={{ background: "var(--theme-bg-widget)", color: "var(--theme-fg-faint)" }}
        >
          {tag}
        </span>
      )}
      {description && (
        <span className="text-xs truncate" style={{ color: "var(--theme-fg-muted)" }}>
          {description}
        </span>
      )}
    </button>
  );
}

function Section({ label, count, children }: { label: string; count: number; children: React.ReactNode }) {
  if (count === 0) return null;
  return (
    <div className="mb-4">
      <div className="text-xs uppercase tracking-wider mb-1" style={labelStyle}>
        {label} ({count})
      </div>
      {children}
    </div>
  );
}

export function OrchestratorPalette() {
  const blocks = useAtomValue(discoveredBlocksAtom);
  const loading = useAtomValue(blocksLoadingAtom);
  const error = useAtomValue(blocksErrorAtom);
  const addNode = useSetAtom(addNodeAtom);
  const onAdd = (seed: NodeSeed) => addNode({ seed });

  return (
    <div
      className="w-64 flex-shrink-0 overflow-auto px-3 py-3 border-r"
      style={{ borderColor: "var(--theme-border)" }}
    >
      <Section label="Control" count={CONTROL_SEEDS.length}>
        {CONTROL_SEEDS.map((c) => (
          <PaletteItem key={c.seed.type} seed={c.seed} label={c.seed.label!} icon={c.icon} onAdd={onAdd} />
        ))}
      </Section>

      <Section label="Built-in Tools" count={BUILTIN_TOOLS.length}>
        {BUILTIN_TOOLS.map((tool) => (
          <PaletteItem
            key={tool}
            seed={{ type: "step", label: tool, tool }}
            label={tool}
            icon={<Wrench size={13} />}
            onAdd={onAdd}
          />
        ))}
      </Section>

      {error && (
        <div className="text-sm mb-3" style={{ color: "var(--theme-gutter-deleted)" }}>
          {error}
        </div>
      )}
      {!error && loading && !blocks && (
        <div className="text-sm" style={{ color: "var(--theme-fg-muted)" }}>
          Discovering building blocks…
        </div>
      )}

      {!error && blocks &&
        BLOCK_GROUPS.map((g) => (
          <Section key={g.key} label={g.label} count={blocks[g.key].length}>
            {blocks[g.key].map((b) => (
              <PaletteItem
                key={b.id}
                seed={{ type: "step", label: b.name, blockId: b.id }}
                label={b.name}
                tag={b.origin}
                description={b.description}
                onAdd={onAdd}
              />
            ))}
          </Section>
        ))}
    </div>
  );
}
