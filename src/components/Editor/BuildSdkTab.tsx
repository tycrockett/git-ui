import { useAtomValue, useSetAtom } from "jotai";
import {
  discoveredBlocksAtom,
  blocksLoadingAtom,
  blocksErrorAtom,
  loadBlocksAtom,
} from "../../stores/buildSdkStore";
import { settingsAtom } from "../../stores/directoryStore";
import type { AgentBlock, DiscoveredBlocks } from "../../services/agentBlocks";
import { ArrowClockwise } from "@phosphor-icons/react";

const GROUPS: { key: keyof DiscoveredBlocks; label: string }[] = [
  { key: "skills", label: "Skills" },
  { key: "subagents", label: "Subagents" },
  { key: "commands", label: "Commands" },
  { key: "mcp", label: "MCP Servers" },
];

function BlockRow({ block }: { block: AgentBlock }) {
  return (
    <div className="flex items-baseline gap-2 py-1">
      <span className="font-medium">{block.name}</span>
      <span
        className="text-[10px] uppercase tracking-wide px-1 rounded"
        style={{ background: "var(--theme-bg-widget)", color: "var(--theme-fg-faint)" }}
      >
        {block.origin}
      </span>
      {block.description && (
        <span className="text-xs truncate" style={{ color: "var(--theme-fg-muted)" }}>
          {block.description}
        </span>
      )}
    </div>
  );
}

export function BuildSdkTab() {
  const blocks = useAtomValue(discoveredBlocksAtom);
  const loading = useAtomValue(blocksLoadingAtom);
  const error = useAtomValue(blocksErrorAtom);
  const loadBlocks = useSetAtom(loadBlocksAtom);
  const settings = useAtomValue(settingsAtom);

  const total = blocks
    ? GROUPS.reduce((n, g) => n + blocks[g.key].length, 0)
    : 0;

  return (
    <div
      className="flex flex-col h-full w-full overflow-auto"
      style={{ background: "var(--theme-bg)", color: "var(--theme-fg)" }}
    >
      <div
        className="flex items-center justify-between px-4 py-3 border-b"
        style={{ borderColor: "var(--theme-border)" }}
      >
        <div>
          <div className="text-lg font-semibold tracking-wide">The Forge</div>
          <div className="text-xs" style={{ color: "var(--theme-fg-faint)" }}>
            Build a Claude agent from your tools, skills, and subagents.
          </div>
        </div>
        <button
          onClick={() => settings.directory && loadBlocks(settings.directory)}
          disabled={loading}
          className="flex items-center gap-1.5 text-xs px-2 py-1 rounded disabled:opacity-50"
          style={{ background: "var(--theme-bg-widget)", color: "var(--theme-fg)" }}
        >
          <ArrowClockwise size={12} className={loading ? "animate-spin" : ""} />
          Reload
        </button>
      </div>

      <div className="flex-1 px-4 py-3">
        {error && (
          <div className="text-sm" style={{ color: "var(--theme-gutter-deleted)" }}>
            {error}
          </div>
        )}
        {!error && loading && !blocks && (
          <div className="text-sm" style={{ color: "var(--theme-fg-muted)" }}>
            Discovering building blocks…
          </div>
        )}
        {!error && blocks && total === 0 && (
          <div className="text-sm" style={{ color: "var(--theme-fg-muted)" }}>
            No skills, subagents, commands, or MCP servers found under ~/.claude or this project.
          </div>
        )}
        {!error && blocks &&
          GROUPS.map((g) => {
            const items = blocks[g.key];
            if (items.length === 0) return null;
            return (
              <div key={g.key} className="mb-5">
                <div
                  className="text-xs uppercase tracking-wider mb-1"
                  style={{ color: "var(--theme-fg-faint)" }}
                >
                  {g.label} ({items.length})
                </div>
                {items.map((b) => (
                  <BlockRow key={b.id} block={b} />
                ))}
              </div>
            );
          })}
      </div>
    </div>
  );
}
