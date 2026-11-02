import type { CommandContext } from "./gitUtils";
import { exec, gitCommand } from "./gitUtils";
import { shellQuote } from "../ontology/prompt";

export type WorktreeInfo = {
  path: string;
  head: string;
  branch: string | null;
};

export type CreatedWorktree = { path: string; setupFailed: string[] };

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
): Promise<CreatedWorktree> => {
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

  return {
    path: worktreePath,
    setupFailed: await setupWorktree(context, wtContext.mainRepoPath, worktreePath),
  };
};

/**
 * Creates a new branch and worktree together at ~/.worktrees/<repo>/<branch>
 */
export const createBranchWithWorktree = async (
  context: CommandContext,
  branchName: string,
  parentBranch?: string
): Promise<CreatedWorktree> => {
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

  return {
    path: worktreePath,
    setupFailed: await setupWorktree(context, wtContext.mainRepoPath, worktreePath),
  };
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

export const deleteWorktreeAndBranch = async (
  mainRepoPath: string,
  worktreePath: string,
  branch: string
): Promise<void> => {
  const mainContext: CommandContext = { directory: mainRepoPath, args: [] };
  try {
    await removeWorktree(mainContext, worktreePath, true);
  } catch {
    await exec(mainContext, "git worktree prune", []);
  }
  await exec(mainContext, `git branch -D ${branch}`, []);
};

export type RepoConfig ={ worktreeInclude?: string; postSetup?: string[] };

const REPO_CONFIG_FILE = "repo-config.json";

export const readRepoConfig = async (mainRepoPath: string): Promise<RepoConfig> =>
  ((await window.store.read(REPO_CONFIG_FILE)) || {})[mainRepoPath] || {};

export const writeRepoConfig = async (mainRepoPath: string, config: RepoConfig) => {
  const all = (await window.store.read(REPO_CONFIG_FILE)) || {};
  await window.store.write(REPO_CONFIG_FILE, { ...all, [mainRepoPath]: config });
};

export const includePatterns = (worktreeInclude = "") =>
  worktreeInclude
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));

const SKIP_TOP = ["node_modules", ".next", ".dart_tool", "build"];

// `ls-files --directory` also lists every parent of a nested match (`apps/` for
// `apps/web/.env`), so a dir is only linked whole when nothing below it was listed.
export const linkTargets = (lsOutput: string): string[] => {
  const entries = lsOutput.split("\n").map((l) => l.trim()).filter(Boolean);
  return entries
    .filter((e) => !e.endsWith("/") || !entries.some((o) => o !== e && o.startsWith(e)))
    .map((e) => e.replace(/\/$/, ""))
    .filter((e) => !SKIP_TOP.includes(e.split("/")[0]));
};

/**
 * Symlinks the repo's worktreeInclude matches from the main checkout into a new
 * worktree, then runs its postSetup commands. Returns what failed.
 */
export const setupWorktree = async (
  context: CommandContext,
  mainRepoPath: string,
  worktreePath: string
): Promise<string[]> => {
  const config = await readRepoConfig(mainRepoPath);
  const patterns = includePatterns(config.worktreeInclude);
  const failed: string[] = [];
  const main = { ...context, directory: mainRepoPath };
  const here = { ...context, directory: worktreePath };

  if (patterns.length) {
    const ls = await exec(
      main,
      "git ls-files --others --ignored --directory",
      patterns.map((p) => shellQuote(`--exclude=${p}`))
    );
    for (const rel of linkTargets(ls.stdout)) {
      const src = shellQuote(`${mainRepoPath}/${rel}`);
      const dst = shellQuote(`${worktreePath}/${rel}`);
      try {
        await exec(
          here,
          `[ -e ${dst} ] || [ -L ${dst} ] || { mkdir -p "$(dirname ${dst})" && ln -s ${src} ${dst}; }`,
          []
        );
      } catch {
        failed.push(`link ${rel}`);
      }
    }
  }

  for (const cmd of config.postSetup || []) {
    try {
      await exec(here, `export MAIN=${shellQuote(mainRepoPath)} HERE=${shellQuote(worktreePath)}; ${cmd}`, []);
    } catch {
      failed.push(cmd);
    }
  }
  return failed;
};
