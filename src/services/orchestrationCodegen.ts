// Pure graph → Python string compiler for the Agent Orchestrator. Emits a
// runnable claude_agent_sdk orchestration script: steps follow the graph's edges
// as ClaudeSDKClient turns (context carried across steps), with loops/branches as
// readable control structure. Linear/tree flows emit in dependency order; DAG
// reconvergence (diamonds) is best-effort. Field names + the ClaudeSDKClient
// multi-turn pattern verified against code.claude.com/docs/en/agent-sdk.

import type { Node, Edge } from "@xyflow/react";
import type { OrchestratorNodeData } from "../stores/orchestratorStore";

type FlowNode = Node<OrchestratorNodeData>;

// JSON string literals are valid Python str, so JSON.stringify handles escaping.
// ponytail: reuse JSON.stringify instead of hand-rolling Python escaping.
const pyStr = (s: string) => JSON.stringify(s);
const pyList = (items: string[]) => `[${items.map(pyStr).join(", ")}]`;
const pad = (depth: number) => "    ".repeat(depth);

// Block ids are `${kind}:${origin}:${name}` (see agentBlocks.ts).
const parseBlockId = (id: string) => {
  const parts = id.split(":");
  return { kind: parts[0], name: parts.slice(2).join(":") };
};
const namesOfKind = (blockIds: string[], kind: string) =>
  blockIds.map(parseBlockId).filter((b) => b.kind === kind).map((b) => b.name);

export function renderOrchestration(nodes: FlowNode[], edges: Edge[]): string {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const outgoing = new Map<string, string[]>();
  const indeg = new Map<string, number>();
  for (const n of nodes) {
    outgoing.set(n.id, []);
    indeg.set(n.id, 0);
  }
  for (const e of edges) {
    if (!byId.has(e.source) || !byId.has(e.target)) continue;
    outgoing.get(e.source)!.push(e.target);
    indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
  }

  // Entry = no incoming edge; if the graph is a pure cycle, start from all nodes.
  const entries = nodes.filter((n) => (indeg.get(n.id) ?? 0) === 0);
  const roots = entries.length ? entries : nodes;

  // Session options are the union of every step's tools/skills; on-disk blocks
  // load via setting_sources and are surfaced as notes.
  const tools = new Set<string>();
  const skills = new Set<string>();
  const subagents = new Set<string>();
  const commands = new Set<string>();
  const mcp = new Set<string>();
  for (const n of nodes) {
    if (n.type !== "step") continue;
    for (const t of n.data.tools) tools.add(t);
    for (const b of n.data.blockIds) {
      const { kind, name } = parseBlockId(b);
      if (kind === "skill") skills.add(name);
      else if (kind === "subagent") subagents.add(name);
      else if (kind === "command") commands.add(name);
      else if (kind === "mcp") mcp.add(name);
    }
  }

  const stepComment = (n: FlowNode) => {
    const bits: string[] = [];
    if (n.data.tools.length) bits.push(`tools: ${n.data.tools.join(", ")}`);
    const sk = namesOfKind(n.data.blockIds, "skill");
    if (sk.length) bits.push(`skills: ${sk.join(", ")}`);
    const others = n.data.blockIds
      .map(parseBlockId)
      .filter((b) => b.kind !== "skill");
    if (others.length) bits.push(`blocks: ${others.map((b) => `${b.name} (${b.kind})`).join(", ")}`);
    return bits.join(" | ");
  };

  const body: string[] = [];
  const visited = new Set<string>();

  const emit = (id: string, depth: number) => {
    if (visited.has(id)) return; // cycle / re-convergence guard
    visited.add(id);
    const n = byId.get(id);
    if (!n) return;
    const kids = outgoing.get(id) ?? [];

    if (n.type === "loop") {
      if (n.data.condition.trim()) body.push(`${pad(depth)}# loop until: ${n.data.condition.trim()}`);
      body.push(`${pad(depth)}for _ in range(${Math.max(1, Math.floor(n.data.count) || 1)}):`);
      const before = body.length;
      for (const k of kids) emit(k, depth + 1);
      if (body.length === before) body.push(`${pad(depth + 1)}pass`);
      return;
    }

    if (n.type === "branch") {
      const cond = n.data.condition.trim();
      // Conditions are authoring labels, not evaluated — surfaced as comments.
      body.push(`${pad(depth)}if True:  # branch${cond ? `: ${cond}` : ""}`);
      const beforeThen = body.length;
      if (kids[0]) emit(kids[0], depth + 1);
      if (body.length === beforeThen) body.push(`${pad(depth + 1)}pass`);
      if (kids.length > 1) {
        body.push(`${pad(depth)}else:`);
        const beforeElse = body.length;
        for (let i = 1; i < kids.length; i++) emit(kids[i], depth + 1);
        if (body.length === beforeElse) body.push(`${pad(depth + 1)}pass`);
      }
      return;
    }

    // step
    const comment = stepComment(n);
    if (comment) body.push(`${pad(depth)}# ${comment}`);
    const prompt = n.data.prompt.trim() || "Describe this step.";
    body.push(`${pad(depth)}await run_step(client, ${pyStr(n.data.label)}, ${pyStr(prompt)})`);
    for (const k of kids) emit(k, depth);
  };

  for (const r of roots) emit(r.id, 2);
  // Recover any entry-less component (e.g. a standalone loop) so no node is dropped.
  for (const n of nodes) if (!visited.has(n.id)) emit(n.id, 2);
  if (body.length === 0) body.push(`${pad(2)}pass`);

  const lines: string[] = [
    "import asyncio",
    "from claude_agent_sdk import (",
    "    ClaudeSDKClient,",
    "    ClaudeAgentOptions,",
    "    AssistantMessage,",
    "    TextBlock,",
    ")",
    "",
  ];

  const notes: string[] = [];
  if (subagents.size) notes.push(`#   subagents (.claude/agents): ${[...subagents].join(", ")}`);
  if (commands.size) notes.push(`#   slash commands (.claude/commands): ${[...commands].join(", ")}`);
  if (mcp.size) notes.push(`#   MCP servers (.mcp.json / ~/.claude.json): ${[...mcp].join(", ")}`);
  if (notes.length) {
    lines.push(
      "# On-disk blocks below load from your .claude config via setting_sources.",
      "# To let the agent call an MCP server's tools, add its tool names",
      '# (pattern: "mcp__<server>__<tool>") to allowed_tools.',
      ...notes,
      "",
    );
  }

  lines.push(
    "async def run_step(client, label, prompt):",
    '    print(f"\\n=== {label} ===")',
    "    await client.query(prompt)",
    "    async for message in client.receive_response():",
    "        if isinstance(message, AssistantMessage):",
    "            for block in message.content:",
    "                if isinstance(block, TextBlock):",
    "                    print(block.text)",
    "",
    "",
    "async def main():",
    "    options = ClaudeAgentOptions(",
  );
  if (tools.size) lines.push(`        allowed_tools=${pyList([...tools])},`);
  lines.push(
    '        permission_mode="acceptEdits",  # tighten to "default" for per-tool prompts',
    '        setting_sources=["user", "project"],',
  );
  if (skills.size) lines.push(`        skills=${pyList([...skills])},`);
  lines.push(
    "    )",
    "    # ponytail: session-level options are the union of every step's tools/skills;",
    "    # ClaudeSDKClient carries context across steps. Per-step tools noted inline.",
    "    async with ClaudeSDKClient(options=options) as client:",
    ...body,
    "",
    "",
    'if __name__ == "__main__":',
    "    asyncio.run(main())",
    "",
  );

  return lines.join("\n");
}
