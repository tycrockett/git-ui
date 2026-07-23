// Pure draft → artifact string mappers. Field names follow the Claude Agent
// SDK (claude_agent_sdk) and the native .claude/agents/*.md subagent format,
// verified against code.claude.com/docs/en/agent-sdk.

import type { AgentBlock, BlockKind } from "./agentBlocks";
import type { AgentDraft } from "../stores/buildSdkStore";

// JSON string literals are valid Python str and YAML double-quoted scalars, so
// JSON.stringify handles all escaping correctly for both outputs.
// ponytail: reuse JSON.stringify instead of hand-rolling Python/YAML escaping.
const pyStr = (s: string) => JSON.stringify(s);
const pyList = (items: string[]) => `[${items.map(pyStr).join(", ")}]`;

const namesOf = (selected: AgentBlock[], kind: BlockKind) =>
  selected.filter((b) => b.kind === kind).map((b) => b.name);

const firstLine = (s: string) =>
  s.trim().split("\n")[0].trim().slice(0, 200);

// The name becomes both a filename and a YAML frontmatter scalar, so strip it
// to a safe set — this blocks path traversal ("../") and keeps it a valid YAML
// plain scalar (raw names like "my: agent" or "@agent" would break parsing).
export const safeAgentName = (name: string) =>
  name.trim().replace(/[^A-Za-z0-9._-]+/g, "-");

export function renderAgentPy(draft: AgentDraft, selected: AgentBlock[]): string {
  const skills = namesOf(selected, "skill");
  const subagents = namesOf(selected, "subagent");
  const commands = namesOf(selected, "command");
  const mcp = namesOf(selected, "mcp");

  const lines: string[] = [
    "import asyncio",
    "from claude_agent_sdk import query, ClaudeAgentOptions",
    "",
  ];

  const notes: string[] = [];
  if (subagents.length) notes.push(`#   subagents (from .claude/agents): ${subagents.join(", ")}`);
  if (commands.length) notes.push(`#   slash commands (from .claude/commands): ${commands.join(", ")}`);
  if (mcp.length) notes.push(`#   MCP servers (from .mcp.json / ~/.claude.json): ${mcp.join(", ")}`);
  if (notes.length) {
    lines.push(
      "# The blocks below are loaded from your .claude config via setting_sources.",
      '# To let the agent call an MCP server\'s tools, add its tool names',
      '# (pattern: "mcp__<server>__<tool>") to allowed_tools.',
      ...notes,
      ""
    );
  }

  const hasPrompt = draft.systemPrompt.trim().length > 0;
  if (hasPrompt) {
    lines.push(`SYSTEM_PROMPT = ${pyStr(draft.systemPrompt)}`, "");
  }

  lines.push("async def main():", "    options = ClaudeAgentOptions(");
  if (hasPrompt) lines.push("        system_prompt=SYSTEM_PROMPT,");
  lines.push(
    `        model=${pyStr(draft.model)},`,
    `        allowed_tools=${pyList(draft.selectedTools)},`,
    `        permission_mode=${pyStr(draft.permissionMode)},`,
    '        setting_sources=["user", "project"],'
  );
  if (skills.length) lines.push(`        skills=${pyList(skills)},`);
  lines.push(
    "    )",
    "    async for message in query(",
    '        prompt="Describe the task for this agent here.",',
    "        options=options,",
    "    ):",
    "        print(message)",
    "",
    "",
    'if __name__ == "__main__":',
    "    asyncio.run(main())",
    ""
  );
  return lines.join("\n");
}

export function renderAgentMd(draft: AgentDraft, selected: AgentBlock[]): string {
  const skills = namesOf(selected, "skill");
  const description = firstLine(draft.systemPrompt) || "Custom agent built with the Forge.";

  const fm: string[] = [
    `name: ${safeAgentName(draft.name) || "my-agent"}`,
    `description: ${pyStr(description)}`,
  ];
  if (draft.selectedTools.length) fm.push(`tools: ${draft.selectedTools.join(", ")}`);
  fm.push(`model: ${draft.model}`, `permissionMode: ${draft.permissionMode}`);
  if (skills.length) fm.push(`skills: ${skills.join(", ")}`);

  const body = draft.systemPrompt.trim() || "Describe the agent's behavior here.";
  return `---\n${fm.join("\n")}\n---\n\n${body}\n`;
}
