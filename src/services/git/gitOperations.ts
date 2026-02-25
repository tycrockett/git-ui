import type { CommandContext } from "./gitUtils";
import type { GitStatusResult, BranchesResult, BranchInfo } from "./gitTypes";
import { exec } from "./gitUtils";
import { hasRemoteBranch } from "./gitRemoteOperations";
import { getDefaultBranch } from "./gitRepositoryOperations";
import { getWorktreeList, getWorktreeContext } from "./gitWorktreeOperations";

/**
 * Gets the current branch name
 */
export const getCurrentBranch = async (directory: string): Promise<string> => {
  const result = await window.cli.run(
    "git branch --show-current",
    [],
    directory
  );
  return result.stdout.trim();
};

/**
 * Gets all branches with their remote status
 */
export const getBranches = async (
  directory: string
): Promise<BranchesResult> => {
  const result = await window.cli.run("git branch", [], directory);

  const branchLines = result.stdout
    .split("\n")
    .filter((line: string) => line.trim());

  // Get actual worktree branches (excluding main repo) for reliable detection
  const [worktrees, wtContext] = await Promise.all([
    getWorktreeList(directory),
    getWorktreeContext(directory),
  ]);
  const worktreeBranches = new Set(
    worktrees
      .filter((wt) => wt.path !== wtContext.mainRepoPath)
      .map((wt) => wt.branch)
      .filter(Boolean)
  );

  const branches = await Promise.all(
    branchLines.map(async (item: string) => {
      // Remove * (current branch) and + (checked out in worktree) prefixes
      const name = item.replace(/^[*+]\s*/, "").trim();
      const isWorktree = worktreeBranches.has(name);
      let lastCommit = "";
      const [hasRemote] = await Promise.all([
        hasRemoteBranch(name, directory),
        window.cli.git(["log", name, "-1", "--format=%h %s"], directory).then(
          (r: any) => { lastCommit = (r.stdout || "").trim(); },
          () => {},
        ),
      ]);
      return { hasRemote, name, isWorktree, lastCommit };
    })
  );
  const [current, defaultBranch] = await Promise.all([
    getCurrentBranch(directory),
    getDefaultBranch(directory),
  ]);
  return { list: branches, current, defaultBranch };
};

/**
 * Creates an empty GitStatusResult
 */
export const emptyResult = (): GitStatusResult => ({
  modified: [],
  added: [],
  deleted: [],
  renamed: [],
  copied: [],
  untracked: [],
});

/**
 * Gets "x files changed, x insertions(+), x deletions(-)" for the current branch
 * from its merge-base with the default branch through HEAD.
 */
export const getBranchDiffStats = async (
  directory: string
): Promise<string> => {
  const defaultBranch = await getDefaultBranch(directory);
  const mergeBaseResult = await window.cli.run("git", [
    "merge-base",
    defaultBranch,
    "HEAD",
  ], directory);
  const mergeBase = mergeBaseResult.stdout.trim();
  if (!mergeBase) return "";
  const diffResult = await window.cli.run("git", [
    "diff",
    "--shortstat",
    `${mergeBase}..HEAD`,
  ], directory);
  return diffResult.stdout.trim() || "0 files changed";
};

/**
 * Gets git status as a structured result
 */
export const gitStatus = async (
  context: CommandContext
): Promise<GitStatusResult> => {
  const { stdout } = await exec(context, "git status --porcelain", []);

  const result = emptyResult();

  stdout
    .split("\n")
    .map((line) => line.replace(/\r$/, ""))
    .filter(Boolean)
    .forEach((line) => {
      const code = line.slice(0, 2);
      let rest = line.slice(3);

      // handle rename / copy: "R  old -> new"
      if (rest.includes(" -> ")) {
        rest = rest.split(" -> ").pop()!.trim();
      }

      if (code === "??") {
        result.untracked.push({ file: rest });
        return;
      }

      if (code.includes("M")) result.modified.push({ file: rest });
      if (code.includes("A")) result.added.push({ file: rest });
      if (code.includes("D")) result.deleted.push({ file: rest });
      if (code.includes("R")) result.renamed.push({ file: rest });
      if (code.includes("C")) result.copied.push({ file: rest });
    });

  return result;
};
