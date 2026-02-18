import type { CommandContext } from "./gitUtils";
import { exec, gitCommand } from "./gitUtils";

export type WorktreeInfo = {
  path: string;
  head: string;
  branch: string | null;
};

export type WorktreeContext = {
  isWorktree: boolean;
  mainRepoPath: string;
  repoName: string;
};

/**
 * Parses `git worktree list --porcelain` into structured data
 */
export const getWorktreeList = async (
  directory: string
): Promise<WorktreeInfo[]> => {
  const output = await gitCommand(["worktree", "list", "--porcelain"], directory);
  if (!output) return [];

  const worktrees: WorktreeInfo[] = [];
  const entries = output.split("\n\n");

  for (const entry of entries) {
    const lines = entry.split("\n").filter(Boolean);
    let path = "";
    let head = "";
    let branch: string | null = null;

    for (const line of lines) {
      if (line.startsWith("worktree ")) {
        path = line.slice("worktree ".length);
      } else if (line.startsWith("HEAD ")) {
        head = line.slice("HEAD ".length);
      } else if (line.startsWith("branch ")) {
        // branch refs/heads/feature -> feature
        const ref = line.slice("branch ".length);
        branch = ref.replace("refs/heads/", "");
      }
    }

    if (path) {
      worktrees.push({ path, head, branch });
    }
  }

  return worktrees;
};

/**
 * Returns worktree context information for the current directory
 * Detects if we're in a worktree vs main repo
 */
export const getWorktreeContext = async (
  directory: string
): Promise<WorktreeContext> => {
  const [gitDir, gitCommonDir] = await Promise.all([
    gitCommand(["rev-parse", "--git-dir"], directory),
    gitCommand(["rev-parse", "--git-common-dir"], directory),
  ]);

  // Normalize paths for comparison
  const normalizedGitDir = gitDir.replace(/\/$/, "");
  const normalizedCommonDir = gitCommonDir.replace(/\/$/, "");

  // If git-dir !== git-common-dir, we're in a worktree
  const isWorktree = normalizedGitDir !== normalizedCommonDir;

  // Main repo path is parent of .git directory
  // For worktree: gitCommonDir is /main/.git, so mainRepoPath is /main
  // For main repo: gitCommonDir is .git, resolve from directory
  let mainRepoPath: string;
  if (isWorktree) {
    // gitCommonDir is absolute path like /path/to/main/.git
    mainRepoPath = normalizedCommonDir.replace(/\/\.git$/, "");
  } else {
    // We're in the main repo
    mainRepoPath = directory;
  }

  // Get repo name from directory basename
  const repoName = mainRepoPath.split("/").pop() || "repo";

  return { isWorktree, mainRepoPath, repoName };
};

/**
 * Returns worktree path if branch has one, null otherwise
 * Excludes the main repo from consideration (only returns actual worktrees)
 */
export const getWorktreeForBranch = async (
  branch: string,
  directory: string
): Promise<string | null> => {
  const [worktrees, wtContext] = await Promise.all([
    getWorktreeList(directory),
    getWorktreeContext(directory),
  ]);
  // Filter out the main repo - we only want actual worktrees
  const actualWorktrees = worktrees.filter(
    (wt) => wt.path !== wtContext.mainRepoPath
  );
  const worktree = actualWorktrees.find((wt) => wt.branch === branch);
  return worktree?.path ?? null;
};

/**
 * Checks if a branch has a worktree and returns info about it
 */
export const branchHasWorktree = async (
  branch: string,
  directory: string
): Promise<{ hasWorktree: boolean; path: string | null }> => {
  const path = await getWorktreeForBranch(branch, directory);
  return { hasWorktree: path !== null, path };
};

/**
 * Gets the user's home directory
 */
const getHomeDirectory = async (context: CommandContext): Promise<string> => {
  const result = await exec(context, "echo $HOME", []);
  return result.stdout.trim();
};

/**
 * Creates a worktree for an existing branch at ~/.worktrees/<repo>/<branch>
 */
export const createWorktree = async (
  context: CommandContext,
  branch: string
): Promise<string> => {
  const [wtContext, homeDir] = await Promise.all([
    getWorktreeContext(context.directory),
    getHomeDirectory(context),
  ]);
  const worktreePath = `${homeDir}/.worktrees/${wtContext.repoName}/${branch}`;

  // Check if worktree already exists
  const existing = await getWorktreeForBranch(branch, context.directory);
  if (existing) {
    throw new Error(`Worktree for '${branch}' already exists at ${existing}`);
  }

  // Create ~/.worktrees/<repo> directory if needed
  await exec(context, `mkdir -p "${homeDir}/.worktrees/${wtContext.repoName}"`, []);

  // Create worktree
  await exec(context, `git worktree add "${worktreePath}" ${branch}`, []);

  return worktreePath;
};

/**
 * Creates a new branch and worktree together at ~/.worktrees/<repo>/<branch>
 */
export const createBranchWithWorktree = async (
  context: CommandContext,
  branchName: string,
  parentBranch?: string
): Promise<string> => {
  const [wtContext, homeDir] = await Promise.all([
    getWorktreeContext(context.directory),
    getHomeDirectory(context),
  ]);
  const worktreePath = `${homeDir}/.worktrees/${wtContext.repoName}/${branchName}`;

  // Check if worktree already exists
  const existing = await getWorktreeForBranch(branchName, context.directory);
  if (existing) {
    throw new Error(`Worktree for '${branchName}' already exists at ${existing}`);
  }

  // Create ~/.worktrees/<repo> directory if needed
  await exec(context, `mkdir -p "${homeDir}/.worktrees/${wtContext.repoName}"`, []);

  // Check if branch already exists — if so, just attach a worktree to it (no -b)
  let branchExists = false;
  try {
    await gitCommand(["rev-parse", "--verify", branchName], context.directory);
    branchExists = true;
  } catch {
    branchExists = false;
  }

  if (branchExists) {
    await exec(
      context,
      `git worktree add "${worktreePath}" ${branchName}`,
      []
    );
  } else {
    const parentRef = parentBranch ? ` ${parentBranch}` : "";
    await exec(
      context,
      `git worktree add -b ${branchName} "${worktreePath}"${parentRef}`,
      []
    );
  }

  return worktreePath;
};

export type BranchLocation = {
  checkedOut: boolean;
  path: string | null;
  isMainRepo: boolean;
};

/**
 * Finds where a branch is checked out, including the main repo.
 * Unlike getWorktreeForBranch(), this also considers the main repo.
 */
export const findBranchLocation = async (
  branch: string,
  directory: string
): Promise<BranchLocation> => {
  const [worktrees, wtContext] = await Promise.all([
    getWorktreeList(directory),
    getWorktreeContext(directory),
  ]);
  const match = worktrees.find((wt) => wt.branch === branch);
  if (!match) return { checkedOut: false, path: null, isMainRepo: false };
  return {
    checkedOut: true,
    path: match.path,
    isMainRepo: match.path === wtContext.mainRepoPath,
  };
};

/**
 * Removes a worktree
 */
export const removeWorktree = async (
  context: CommandContext,
  worktreePath: string,
  force: boolean = false
): Promise<void> => {
  const forceFlag = force ? " --force" : "";
  await exec(context, `git worktree remove${forceFlag} "${worktreePath}"`, []);
};
