import type { CommandContext } from "./gitUtils";
import type { GitStatusResult, BranchesResult, BranchInfo } from "./gitTypes";
import { exec } from "./gitUtils";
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
  // Fetch everything up front in one parallel batch. Crucially, the set of
  // remote branches is fetched once (`git branch -r`) instead of probing each
  // local branch with a separate `git show-branch` spawn — that per-branch
  // fan-out was O(branches) git processes on every directory change.
  const [result, worktrees, wtContext, current, defaultBranch, remoteResult] =
    await Promise.all([
      window.cli.run("git branch -v --no-abbrev", [], directory),
      getWorktreeList(directory),
      getWorktreeContext(directory),
      getCurrentBranch(directory),
      getDefaultBranch(directory),
      window.cli
        .run("git branch -r --no-abbrev", [], directory)
        .catch(() => ({ stdout: "" })),
    ]);

  const branchLines = result.stdout
    .split("\n")
    .filter((line: string) => line.trim());

  const worktreeBranches = new Set(
    worktrees
      .filter((wt) => wt.path !== wtContext.mainRepoPath)
      .map((wt) => wt.branch)
      .filter(Boolean)
  );

  // e.g. "origin/main", "origin/feature/x" (skip the "origin/HEAD -> ..." line)
  const remoteBranches = new Set(
    (remoteResult.stdout || "")
      .split("\n")
      .map((l: string) => l.trim())
      .filter((l: string) => l && !l.includes("->"))
  );

  const branches = branchLines.map((item: string) => {
    // Remove * (current branch) and + (checked out in worktree) prefixes
    const clean = item.replace(/^[*+]\s*/, "").trim();
    // git branch -v format: "name   <hash> <subject>"
    const match = clean.match(/^(\S+)\s+([a-f0-9]+)\s+(.*)/);
    const name = match ? match[1] : clean;
    const lastCommit = match ? `${match[2].slice(0, 7)} ${match[3]}` : "";
    const isWorktree = worktreeBranches.has(name);
    const hasRemote = remoteBranches.has(`origin/${name}`);
    return { hasRemote, name, isWorktree, lastCommit };
  });
  branches.sort((a, b) => {
    if (a.name === defaultBranch) return -1;
    if (b.name === defaultBranch) return 1;
    return 0;
  });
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

  try {
    const log = await exec(context, "git", ["log", "HEAD", "--not", "--remotes", "--format=%h%x09%s"]);
    result.unpushed = log.stdout
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [hash, ...subject] = line.split("\t");
        return { hash, subject: subject.join("\t") };
      });
  } catch {
    result.unpushed = [];
  }

  return result;
};
