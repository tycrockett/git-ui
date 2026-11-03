import type { ParsedCommand } from "../../types/commands";

// Verbs the MCP runCommand tool may run — the rest of the registry deletes, commits
// or merges, and wants a human at the keyboard. Matched against the registry's keys,
// so it is case-sensitive for the same reason executeCommand is.
export const MCP_COMMANDS = new Set(["new", "go", "tab", "edit", "delete", "browser"]);

/**
 * Parses command line input, handling quoted strings and expanding combined flags
 */
export const parseCommand = (input: string): ParsedCommand => {
  const parts: string[] = [];
  let current = "";
  let quote = "";

  for (let i = 0; i < input.length; i++) {
    const char = input[i];

    if (char === "\\" && /["'\\]/.test(input[i + 1] ?? "")) {
      current += input[++i];
    } else if (char === '"' || char === "'") {
      if (!quote) quote = char;
      else if (quote === char) quote = "";
      else current += char;
    } else if (char === " " && !quote) {
      if (current.trim()) {
        parts.push(current.trim());
        current = "";
      }
    } else {
      current += char;
    }
  }

  if (current.trim()) {
    parts.push(current.trim());
  }

  const command = parts[0] || "";
  let args = parts.slice(1);

  // Expand combined short flags (e.g., '-dr' -> '-d', '-r')
  args = args.flatMap((arg) => {
    // Only split if it's a short flag (starts with '-' but not '--') and has multiple characters
    // Don't split flags that contain '=' as they are flag-value pairs (e.g., '-l=15')
    if (arg.startsWith("-") && !arg.startsWith("--") && arg.length > 2 && !arg.includes("=")) {
      // Split into individual flags: '-dr' -> ['-d', '-r']
      return arg
        .slice(1)
        .split("")
        .map((char) => `-${char}`);
    }
    return arg;
  });

  return { command, args };
};

// The gate a whole runCommand batch passes before any of it runs: the refusal for the
// first verb Claude may not run, or null. Refusing halfway through a batch would leave
// a branch nobody asked for behind it.
export const mcpRefusal = (cmds: string[]): string | null => {
  for (const cmd of cmds) {
    const { command } = parseCommand(cmd);
    if (!MCP_COMMANDS.has(command))
      return `'${command}' is not one Claude may run, so none of the batch ran. Allowed: ${[...MCP_COMMANDS].join(", ")}.`;
  }
  return null;
};

const NON_RESULT_COMMANDS = new Set(["cd", "..", "terminal", "close", "debug", "edit", "notes", "snippets", "ai", "open", "browser", "diff", "bolt", "repo", "mkdir", "clear"]);

// `bm` and `bm go` open the browser view; `bm list` and friends still print.
export const isNonResultCommand = (cmd: string) => {
  const trimmed = cmd.trim();
  const command = trimmed.split(/\s+/)[0].toLowerCase();
  return NON_RESULT_COMMANDS.has(command) || command.startsWith(":") || trimmed === "bm" || trimmed.startsWith("bm go ") || trimmed.startsWith("board ");
};
