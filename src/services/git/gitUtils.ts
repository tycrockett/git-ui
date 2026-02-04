import type { GitResult } from "./gitTypes";

export type CommandContext = {
  directory: string;
  args: string[];
  verbose?: boolean;
  add?: (item: any) => void;
  setCmd?: (cmd: string) => void;
};

/**
 * Extracts flags (arguments starting with -- or -) from context args
 */
export const getFlags = (
  context: CommandContext,
  filter?: string[]
): string[] => {
  const filtered = filter?.length
    ? context.args.filter((item: string) => !filter?.includes(item))
    : context.args;
  return filtered.filter(
    (item: string) => item.startsWith("--") || item.startsWith("-")
  );
};

/**
 * Executes a command and optionally logs it if verbose mode is enabled
 */
export const exec = async (
  context: CommandContext,
  command: string,
  args: string[]
) => {
  const result = await window.cli.run(command, args, context.directory);
  if (context.verbose && context.add) {
    context.add({
      type: "git-message",
      key: Date.now() + Math.random(),
      message: `${command} ${args.join(" ")}`,
      icon: "terminal",
    });
  }
  return result;
};

/**
 * Wrapper for git CLI commands
 */
export const git = (args: string[], cwd: string): Promise<GitResult> =>
  window.cli.git(args, cwd) as Promise<GitResult>;

/**
 * Executes a git command and returns the trimmed stdout
 */
export const gitCommand = async (
  args: string[],
  directory: string
): Promise<string> => {
  const result = await window.cli.git(args, directory);
  return result.stdout.trim();
};
