import { atom } from "jotai";
import {
  discoverBlocks,
  join,
  type AgentBlock,
  type DiscoveredBlocks,
} from "../services/agentBlocks";
import { renderAgentPy, renderAgentMd, safeAgentName } from "../services/agentCodegen";

// Re-exported so the panel keeps importing it from the store.
export { safeAgentName };

// null = not yet loaded (distinct from loaded-but-empty).
export const discoveredBlocksAtom = atom<DiscoveredBlocks | null>(null);
export const blocksLoadingAtom = atom<boolean>(false);
export const blocksErrorAtom = atom<string | null>(null);

export const loadBlocksAtom = atom(null, async (_get, set, projectDir: string) => {
  set(blocksErrorAtom, null);
  set(blocksLoadingAtom, true);
  try {
    set(discoveredBlocksAtom, await discoverBlocks(projectDir));
  } catch (err: any) {
    set(blocksErrorAtom, err?.message || "Failed to discover agent blocks");
  } finally {
    set(blocksLoadingAtom, false);
  }
});

// ---- Agent draft: the in-progress agent being composed ----
// Option lists reflect the Claude Agent SDK surface. Sub-plan 04 verifies the
// exact ClaudeAgentOptions field names against the Agent SDK docs before
// generating; these are the values the GUI offers.
export const BUILTIN_TOOLS = [
  "Read", "Write", "Edit", "Bash", "Glob", "Grep",
  "WebSearch", "WebFetch", "Task", "TodoWrite", "NotebookEdit",
] as const;

export const MODEL_OPTIONS = [
  "claude-opus-4-8", "claude-sonnet-5", "claude-haiku-4-5",
  "claude-fable-5", "claude-opus-4-7",
] as const;

export const PERMISSION_MODES = [
  "default", "acceptEdits", "plan", "bypassPermissions",
] as const;

export type PermissionMode = (typeof PERMISSION_MODES)[number];

export type AgentDraft = {
  name: string;
  systemPrompt: string;
  model: string;
  permissionMode: PermissionMode;
  selectedTools: string[]; // built-in tool names
  selectedBlockIds: string[]; // ids into discoveredBlocksAtom
};

// Fresh arrays each call so reset can't alias the live draft's arrays.
const makeDefaultDraft = (): AgentDraft => ({
  name: "",
  systemPrompt: "",
  model: MODEL_OPTIONS[0],
  permissionMode: "default",
  selectedTools: [...BUILTIN_TOOLS], // SDK default is all tools allowed
  selectedBlockIds: [],
});

export const agentDraftAtom = atom<AgentDraft>(makeDefaultDraft());

export const updateDraftAtom = atom(null, (get, set, patch: Partial<AgentDraft>) => {
  set(agentDraftAtom, { ...get(agentDraftAtom), ...patch });
});

const toggle = (list: string[], value: string) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

export const toggleToolAtom = atom(null, (get, set, tool: string) => {
  const d = get(agentDraftAtom);
  set(agentDraftAtom, { ...d, selectedTools: toggle(d.selectedTools, tool) });
});

export const toggleBlockAtom = atom(null, (get, set, blockId: string) => {
  const d = get(agentDraftAtom);
  set(agentDraftAtom, { ...d, selectedBlockIds: toggle(d.selectedBlockIds, blockId) });
});

export const resetDraftAtom = atom(null, (_get, set) => set(agentDraftAtom, makeDefaultDraft()));

// ---- Generation: draft -> agent.py + native .claude/agents/<name>.md ----

const selectedBlocksFrom = (
  blocks: DiscoveredBlocks | null,
  ids: string[]
): AgentBlock[] => {
  if (!blocks) return [];
  const all = [...blocks.skills, ...blocks.subagents, ...blocks.commands, ...blocks.mcp];
  const set = new Set(ids);
  return all.filter((b) => set.has(b.id));
};

// Live preview — recomputed as the draft changes.
export const agentArtifactsAtom = atom((get) => {
  const draft = get(agentDraftAtom);
  const selected = selectedBlocksFrom(get(discoveredBlocksAtom), draft.selectedBlockIds);
  return { py: renderAgentPy(draft, selected), md: renderAgentMd(draft, selected) };
});

export type BuildStatus = { state: "idle" | "ok" | "error"; message?: string };
export const buildStatusAtom = atom<BuildStatus>({ state: "idle" });

export const buildAgentAtom = atom(null, async (get, set, projectDir: string) => {
  const draft = get(agentDraftAtom);
  const name = safeAgentName(draft.name);
  if (!name) {
    set(buildStatusAtom, { state: "error", message: "Agent needs a name." });
    return;
  }
  const { py, md } = get(agentArtifactsAtom);
  try {
    const agentsDir = join(projectDir, ".claude", "agents");
    await window.file.mkdir(agentsDir);
    // ponytail: plain overwrite, no confirm — add confirm-on-overwrite if it bites.
    await window.file.write(join(projectDir, "agent.py"), py);
    await window.file.write(join(agentsDir, `${name}.md`), md);
    set(buildStatusAtom, {
      state: "ok",
      message: `Wrote agent.py and .claude/agents/${name}.md`,
    });
  } catch (err: any) {
    set(buildStatusAtom, { state: "error", message: err?.message || "Failed to write files" });
  }
});
