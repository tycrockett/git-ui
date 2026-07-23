import { useAtomValue, useSetAtom } from "jotai";
import { discoveredBlocksAtom } from "../../stores/buildSdkStore";
import {
  selectedNodeAtom,
  patchNodeDataAtom,
  BUILTIN_TOOLS,
  type FlowNode,
} from "../../stores/orchestratorStore";
import { BLOCK_GROUPS, type AgentBlock } from "../../services/agentBlocks";
import { CheckSquare, Square } from "@phosphor-icons/react";

const FORGE_FONT = "'Cinzel', serif";
const labelStyle = { color: "var(--theme-fg-faint)", fontFamily: FORGE_FONT };
const fieldStyle = {
  background: "var(--theme-bg-input)",
  color: "var(--theme-fg)",
  borderColor: "var(--theme-border)",
};

const toggle = (list: string[], value: string) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

function CheckRow({ checked, onToggle, label, tag }: {
  checked: boolean;
  onToggle: () => void;
  label: string;
  tag?: string;
}) {
  return (
    <button
      onClick={onToggle}
      className="flex items-center gap-2 py-1 w-full text-left"
      style={{ color: "var(--theme-fg)" }}
    >
      {checked ? (
        <CheckSquare size={14} className="flex-shrink-0" style={{ color: "var(--theme-accent)" }} />
      ) : (
        <Square size={14} className="flex-shrink-0" style={{ color: "var(--theme-fg-faint)" }} />
      )}
      <span className="text-sm truncate">{label}</span>
      {tag && (
        <span
          className="text-[10px] uppercase tracking-wide px-1 rounded flex-shrink-0"
          style={{ background: "var(--theme-bg-widget)", color: "var(--theme-fg-faint)" }}
        >
          {tag}
        </span>
      )}
    </button>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-xs uppercase tracking-wider mb-1 mt-4 first:mt-0" style={labelStyle}>
      {children}
    </div>
  );
}

function StepInspector({ node }: { node: FlowNode }) {
  const blocks = useAtomValue(discoveredBlocksAtom);
  const patch = useSetAtom(patchNodeDataAtom);
  const { prompt, blockIds, tools } = node.data;

  return (
    <>
      <SectionLabel>Prompt</SectionLabel>
      <textarea
        value={prompt}
        onChange={(e) => patch({ id: node.id, patch: { prompt: e.target.value } })}
        placeholder="What should this step ask the agent to do?"
        rows={5}
        className="w-full text-sm px-2 py-1 rounded border font-mono resize-y"
        style={fieldStyle}
      />

      <SectionLabel>Built-in Tools</SectionLabel>
      {BUILTIN_TOOLS.map((tool) => (
        <CheckRow
          key={tool}
          checked={tools.includes(tool)}
          onToggle={() => patch({ id: node.id, patch: { tools: toggle(tools, tool) } })}
          label={tool}
        />
      ))}

      {blocks &&
        BLOCK_GROUPS.map((g) => {
          const items: AgentBlock[] = blocks[g.key];
          if (items.length === 0) return null;
          return (
            <div key={g.key}>
              <SectionLabel>{g.label}</SectionLabel>
              {items.map((b) => (
                <CheckRow
                  key={b.id}
                  checked={blockIds.includes(b.id)}
                  onToggle={() => patch({ id: node.id, patch: { blockIds: toggle(blockIds, b.id) } })}
                  label={b.name}
                  tag={b.origin}
                />
              ))}
            </div>
          );
        })}
    </>
  );
}

function LoopInspector({ node }: { node: FlowNode }) {
  const patch = useSetAtom(patchNodeDataAtom);
  return (
    <>
      <SectionLabel>Iterations</SectionLabel>
      <input
        type="number"
        min={1}
        value={node.data.count}
        onChange={(e) => patch({ id: node.id, patch: { count: Math.max(1, Math.floor(Number(e.target.value)) || 1) } })}
        className="w-full text-sm px-2 py-1 rounded border"
        style={fieldStyle}
      />
      <SectionLabel>Until condition (optional)</SectionLabel>
      <input
        value={node.data.condition}
        onChange={(e) => patch({ id: node.id, patch: { condition: e.target.value } })}
        placeholder="e.g. tests pass"
        className="w-full text-sm px-2 py-1 rounded border"
        style={fieldStyle}
      />
    </>
  );
}

function BranchInspector({ node }: { node: FlowNode }) {
  const patch = useSetAtom(patchNodeDataAtom);
  return (
    <>
      <SectionLabel>Condition</SectionLabel>
      <input
        value={node.data.condition}
        onChange={(e) => patch({ id: node.id, patch: { condition: e.target.value } })}
        placeholder="e.g. build succeeded"
        className="w-full text-sm px-2 py-1 rounded border"
        style={fieldStyle}
      />
    </>
  );
}

export function OrchestratorInspector() {
  const node = useAtomValue(selectedNodeAtom);
  if (!node) return null;

  return (
    <div
      className="w-72 flex-shrink-0 overflow-auto px-3 py-3 border-l"
      style={{ borderColor: "var(--theme-border)" }}
    >
      <div className="text-sm font-semibold mb-1 truncate" style={{ fontFamily: FORGE_FONT }}>
        {node.data.label}
      </div>
      <div className="text-[10px] uppercase tracking-wide mb-2" style={labelStyle}>
        {node.type}
      </div>
      {node.type === "step" && <StepInspector node={node} />}
      {node.type === "loop" && <LoopInspector node={node} />}
      {node.type === "branch" && <BranchInspector node={node} />}
    </div>
  );
}
