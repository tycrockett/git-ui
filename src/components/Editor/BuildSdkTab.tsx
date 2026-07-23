import { useAtomValue, useSetAtom } from "jotai";
import {
  discoveredBlocksAtom,
  blocksLoadingAtom,
  blocksErrorAtom,
  loadBlocksAtom,
  agentDraftAtom,
  updateDraftAtom,
  toggleToolAtom,
  toggleBlockAtom,
  BUILTIN_TOOLS,
  MODEL_OPTIONS,
  PERMISSION_MODES,
  type PermissionMode,
} from "../../stores/buildSdkStore";
import { settingsAtom } from "../../stores/directoryStore";
import type { AgentBlock, DiscoveredBlocks } from "../../services/agentBlocks";
import { ArrowClockwise, CheckSquare, Square } from "@phosphor-icons/react";

const GROUPS: { key: keyof DiscoveredBlocks; label: string }[] = [
  { key: "skills", label: "Skills" },
  { key: "subagents", label: "Subagents" },
  { key: "commands", label: "Commands" },
  { key: "mcp", label: "MCP Servers" },
];

function CheckRow({
  checked,
  onToggle,
  label,
  tag,
  description,
}: {
  checked: boolean;
  onToggle: () => void;
  label: string;
  tag?: string;
  description?: string;
}) {
  return (
    <button
      onClick={onToggle}
      className="flex items-baseline gap-2 py-1 w-full text-left"
      style={{ color: "var(--theme-fg)" }}
    >
      {checked ? (
        <CheckSquare size={14} className="flex-shrink-0 self-center" style={{ color: "var(--theme-accent)" }} />
      ) : (
        <Square size={14} className="flex-shrink-0 self-center" style={{ color: "var(--theme-fg-faint)" }} />
      )}
      <span className="font-medium">{label}</span>
      {tag && (
        <span
          className="text-[10px] uppercase tracking-wide px-1 rounded"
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

const fieldStyle = {
  background: "var(--theme-bg-input)",
  color: "var(--theme-fg)",
  borderColor: "var(--theme-border)",
};

export function BuildSdkTab() {
  const blocks = useAtomValue(discoveredBlocksAtom);
  const loading = useAtomValue(blocksLoadingAtom);
  const error = useAtomValue(blocksErrorAtom);
  const loadBlocks = useSetAtom(loadBlocksAtom);
  const settings = useAtomValue(settingsAtom);

  const draft = useAtomValue(agentDraftAtom);
  const updateDraft = useSetAtom(updateDraftAtom);
  const toggleTool = useSetAtom(toggleToolAtom);
  const toggleBlock = useSetAtom(toggleBlockAtom);

  const allBlocks: AgentBlock[] = blocks
    ? GROUPS.flatMap((g) => blocks[g.key])
    : [];
  const selectedBlockCount = allBlocks.filter((b) =>
    draft.selectedBlockIds.includes(b.id)
  ).length;

  return (
    <div
      className="flex flex-col h-full w-full"
      style={{ background: "var(--theme-bg)", color: "var(--theme-fg)" }}
    >
      <div
        className="flex items-center justify-between px-4 py-3 border-b flex-shrink-0"
        style={{ borderColor: "var(--theme-border)" }}
      >
        <div>
          <div className="text-lg font-semibold tracking-wide">The Forge</div>
          <div className="text-xs" style={{ color: "var(--theme-fg-faint)" }}>
            Compose a Claude agent from your tools, skills, and subagents.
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

      <div className="flex flex-1 min-h-0">
        {/* Config form */}
        <div className="w-1/2 overflow-auto px-4 py-3 border-r" style={{ borderColor: "var(--theme-border)" }}>
          <label className="block text-xs uppercase tracking-wider mb-1" style={{ color: "var(--theme-fg-faint)" }}>
            Name
          </label>
          <input
            value={draft.name}
            onChange={(e) => updateDraft({ name: e.target.value })}
            placeholder="my-agent"
            className="w-full text-sm px-2 py-1 rounded border mb-4"
            style={fieldStyle}
          />

          <label className="block text-xs uppercase tracking-wider mb-1" style={{ color: "var(--theme-fg-faint)" }}>
            System Prompt
          </label>
          <textarea
            value={draft.systemPrompt}
            onChange={(e) => updateDraft({ systemPrompt: e.target.value })}
            placeholder="You are a helpful agent that…"
            rows={6}
            className="w-full text-sm px-2 py-1 rounded border mb-4 font-mono resize-y"
            style={fieldStyle}
          />

          <label className="block text-xs uppercase tracking-wider mb-1" style={{ color: "var(--theme-fg-faint)" }}>
            Model
          </label>
          <select
            value={draft.model}
            onChange={(e) => updateDraft({ model: e.target.value })}
            className="w-full text-sm px-2 py-1 rounded border mb-4"
            style={fieldStyle}
          >
            {MODEL_OPTIONS.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>

          <label className="block text-xs uppercase tracking-wider mb-1" style={{ color: "var(--theme-fg-faint)" }}>
            Permission Mode
          </label>
          <select
            value={draft.permissionMode}
            onChange={(e) => updateDraft({ permissionMode: e.target.value as PermissionMode })}
            className="w-full text-sm px-2 py-1 rounded border mb-4"
            style={fieldStyle}
          >
            {PERMISSION_MODES.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>

          <div className="text-xs" style={{ color: "var(--theme-fg-muted)" }}>
            {draft.selectedTools.length} tools · {selectedBlockCount} blocks selected
          </div>
        </div>

        {/* Palette */}
        <div className="w-1/2 overflow-auto px-4 py-3">
          <div className="mb-5">
            <div className="text-xs uppercase tracking-wider mb-1" style={{ color: "var(--theme-fg-faint)" }}>
              Built-in Tools
            </div>
            {BUILTIN_TOOLS.map((tool) => (
              <CheckRow
                key={tool}
                checked={draft.selectedTools.includes(tool)}
                onToggle={() => toggleTool(tool)}
                label={tool}
              />
            ))}
          </div>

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
          {!error && blocks && allBlocks.length === 0 && (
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
                  <div className="text-xs uppercase tracking-wider mb-1" style={{ color: "var(--theme-fg-faint)" }}>
                    {g.label} ({items.length})
                  </div>
                  {items.map((b) => (
                    <CheckRow
                      key={b.id}
                      checked={draft.selectedBlockIds.includes(b.id)}
                      onToggle={() => toggleBlock(b.id)}
                      label={b.name}
                      tag={b.origin}
                      description={b.description}
                    />
                  ))}
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}
