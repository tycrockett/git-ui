// Discovers Claude agent building blocks that already live on disk — skills,
// subagents, slash commands, and MCP servers — under the user's ~/.claude and
// the project's .claude. Reads only through the existing window.file/window.env
// bridge; missing files/dirs are normal and yield empty, never throw.

export type BlockKind = "skill" | "subagent" | "command" | "mcp";
export type BlockOrigin = "user" | "project";

export type AgentBlock = {
  id: string; // stable, unique: `${kind}:${origin}:${name}`
  kind: BlockKind;
  origin: BlockOrigin;
  name: string;
  description: string;
  path?: string; // source file, for skills/subagents/commands
  model?: string; // subagents only
  tools?: string; // subagents only
};

export type DiscoveredBlocks = {
  skills: AgentBlock[];
  subagents: AgentBlock[];
  commands: AgentBlock[];
  mcp: AgentBlock[];
};

// Display grouping for discovered blocks, in palette/inspector render order.
export const BLOCK_GROUPS: { key: keyof DiscoveredBlocks; label: string }[] = [
  { key: "skills", label: "Skills" },
  { key: "subagents", label: "Subagents" },
  { key: "commands", label: "Commands" },
  { key: "mcp", label: "MCP Servers" },
];

export const join = (...parts: string[]) => parts.join("/").replace(/\/+/g, "/");

// Minimal `---`-delimited `key: value` frontmatter parser: single-line values
// only, surrounding quotes stripped.
// ponytail: line-based key:value, not YAML — add a YAML dep only if a block
// genuinely needs nested/multi-line frontmatter.
export function parseFrontmatter(text: string): Record<string, string> {
  if (!text.startsWith("---")) return {};
  const end = text.indexOf("\n---", 3);
  if (end === -1) return {};
  const out: Record<string, string> = {};
  for (const line of text.slice(3, end).split("\n")) {
    const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (
      v.length >= 2 &&
      ((v[0] === '"' && v[v.length - 1] === '"') ||
        (v[0] === "'" && v[v.length - 1] === "'"))
    ) {
      v = v.slice(1, -1);
    }
    out[m[1]] = v;
  }
  return out;
}

async function readdirSafe(dir: string) {
  try {
    return await window.file.readdir(dir);
  } catch {
    return [];
  }
}

async function readSafe(filePath: string): Promise<string | null> {
  try {
    return await window.file.read(filePath);
  } catch {
    return null;
  }
}

async function discoverSkills(root: string, origin: BlockOrigin): Promise<AgentBlock[]> {
  const entries = await readdirSafe(join(root, "skills"));
  const blocks = await Promise.all(
    entries
      .filter((e) => e.isDirectory)
      .map(async (e) => {
        const path = join(root, "skills", e.name, "SKILL.md");
        const text = await readSafe(path);
        if (text === null) return null;
        const fm = parseFrontmatter(text);
        return {
          id: `skill:${origin}:${fm.name || e.name}`,
          kind: "skill" as const,
          origin,
          name: fm.name || e.name,
          description: fm.description || "",
          path,
        };
      })
  );
  return blocks.filter(Boolean) as AgentBlock[];
}

async function discoverMarkdown(
  root: string,
  origin: BlockOrigin,
  subdir: "agents" | "commands",
  kind: "subagent" | "command"
): Promise<AgentBlock[]> {
  const entries = await readdirSafe(join(root, subdir));
  const blocks = await Promise.all(
    entries
      .filter((e) => !e.isDirectory && e.name.endsWith(".md"))
      .map(async (e) => {
        const path = join(root, subdir, e.name);
        const text = await readSafe(path);
        if (text === null) return null;
        const fm = parseFrontmatter(text);
        const name = fm.name || e.name.replace(/\.md$/, "");
        return {
          id: `${kind}:${origin}:${name}`,
          kind,
          origin,
          name,
          description: fm.description || "",
          path,
          ...(kind === "subagent" ? { model: fm.model, tools: fm.tools } : {}),
        };
      })
  );
  return blocks.filter(Boolean) as AgentBlock[];
}

async function discoverMcp(configPath: string, origin: BlockOrigin): Promise<AgentBlock[]> {
  const text = await readSafe(configPath);
  if (text === null) return [];
  let servers: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(text);
    // Both ~/.claude.json and .mcp.json use the standard { mcpServers: {...} } shape.
    servers = parsed?.mcpServers ?? {};
  } catch {
    return [];
  }
  return Object.keys(servers).map((name) => ({
    id: `mcp:${origin}:${name}`,
    kind: "mcp" as const,
    origin,
    name,
    description: "",
  }));
}

export async function discoverBlocks(projectDir: string): Promise<DiscoveredBlocks> {
  const home = await window.env.homeDir();
  const userRoot = join(home, ".claude");
  const projectRoot = join(projectDir, ".claude");
  // When the project dir is the home dir (the default when no directory is
  // stored), the two roots collide — scan the project side only when distinct.
  const scanProject = Boolean(projectDir) && projectRoot !== userRoot;

  const [
    userSkills,
    projectSkills,
    userAgents,
    projectAgents,
    userCommands,
    projectCommands,
    userMcp,
    projectMcp,
  ] = await Promise.all([
    discoverSkills(userRoot, "user"),
    scanProject ? discoverSkills(projectRoot, "project") : Promise.resolve([]),
    discoverMarkdown(userRoot, "user", "agents", "subagent"),
    scanProject ? discoverMarkdown(projectRoot, "project", "agents", "subagent") : Promise.resolve([]),
    discoverMarkdown(userRoot, "user", "commands", "command"),
    scanProject ? discoverMarkdown(projectRoot, "project", "commands", "command") : Promise.resolve([]),
    // MCP config lives outside .claude: user-global in ~/.claude.json, project in <dir>/.mcp.json.
    discoverMcp(join(home, ".claude.json"), "user"),
    scanProject ? discoverMcp(join(projectDir, ".mcp.json"), "project") : Promise.resolve([]),
  ]);

  return {
    skills: [...userSkills, ...projectSkills],
    subagents: [...userAgents, ...projectAgents],
    commands: [...userCommands, ...projectCommands],
    mcp: [...userMcp, ...projectMcp],
  };
}
