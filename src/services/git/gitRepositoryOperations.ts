import { getCurrentBranch } from "./gitOperations";
import { git } from "./gitUtils";

/**
 * Checks if a directory is a git repository
 */
export const isInGit = async (directory: string): Promise<boolean> => {
  try {
    await window.cli.run("cd .", [], directory);
    const result = await window.cli.run(
      "git rev-parse --is-inside-work-tree",
      [],
      directory
    );
    return result.stdout.trim() === "true";
  } catch {
    return false;
  }
};

/**
 * Returns the repository name — the folder containing the main `.git` directory —
 * or null when the directory isn't a git repo. For worktrees this resolves to the
 * shared main repo name rather than the worktree folder.
 */
export const getRepoName = async (directory: string): Promise<string | null> => {
  try {
    const result = await git(["rev-parse", "--git-common-dir"], directory);
    const commonDir = result.stdout?.trim();
    if (!commonDir) return null;
    const absCommonDir = commonDir.startsWith("/")
      ? commonDir
      : `${directory}/${commonDir}`;
    const parts = absCommonDir.replace(/\/+$/, "").split("/").filter(Boolean);
    parts.pop(); // drop the ".git" segment, leaving the repo root
    return parts.pop() ?? null;
  } catch {
    return null;
  }
};

/**
 * Gets commit logs with file changes
 */
export const getLogs = async (
  directory: string,
  args: string[]
): Promise<Record<string, string[]>> => {
  const [defaultBranch, currentBranch] = await Promise.all([
    getDefaultBranch(directory),
    getCurrentBranch(directory),
  ]);
  const command =
    currentBranch === defaultBranch
      ? "git log --oneline --name-only --no-merges -5 " + args.join(" ") + " --"
      : `git show --name-only --oneline ${defaultBranch}..HEAD`;
  const result = await window.cli.run(command, [], directory);
  try {
    const split = result.stdout.split("\n");
    let key = "";
    return split.reduce(
      (prev, item) => {
        if (item.includes(" ")) {
          key = item;
        }
        if (key !== item) {
          return { ...prev, [key]: [...(prev[key] || []), item] };
        }
        return prev;
      },
      {} as Record<string, string[]>
    );
  } catch (err) {
    console.log(err);
    return {};
  }
};

// A four-command resolver with two 2s network fallbacks behind it, and the answer
// never changes for a checkout. Every caller shares one entry; failures are not
// cached, or a fresh `git init` would stay broken for the life of the window.
const defaultBranchCache = new Map<string, string>();

/**
 * Gets the default branch name (main/master) using multiple fallback strategies
 */
export const getDefaultBranch = async (cwd: string): Promise<string> => {
  const hit = defaultBranchCache.get(cwd);
  if (hit) return hit;
  const branch = await resolveDefaultBranch(cwd);
  defaultBranchCache.set(cwd, branch);
  return branch;
};

const resolveDefaultBranch = async (cwd: string): Promise<string> => {
  const clean = (s: string) => s.trim();

  // Run fast local checks in parallel first
  const [strategy2Result, strategy3Result, mainCheck, masterCheck] =
    await Promise.allSettled([
      // 2) If origin/HEAD is a proper symref locally
      git(
        ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"],
        cwd
      ),
      // 3) If rev-parse returns "origin/main" (but ignore "origin/HEAD" / "HEAD")
      git(["rev-parse", "--abbrev-ref", "origin/HEAD"], cwd),
      // 5a) Check for main branch locally
      git(["branch", "--list", "main"], cwd),
      // 5b) Check for master branch locally
      git(["branch", "--list", "master"], cwd),
    ]);

  // Check strategy 2 result
  if (strategy2Result.status === "fulfilled") {
    const ref = clean(strategy2Result.value.stdout);
    if (ref.startsWith("origin/")) return ref.slice("origin/".length);
  }

  // Check strategy 3 result
  if (strategy3Result.status === "fulfilled") {
    const ref = clean(strategy3Result.value.stdout);
    if (ref.startsWith("origin/") && ref !== "origin/HEAD")
      return ref.slice("origin/".length);
  }

  // Check strategy 5 results
  if (mainCheck.status === "fulfilled" && clean(mainCheck.value.stdout))
    return "main";
  if (masterCheck.status === "fulfilled" && clean(masterCheck.value.stdout))
    return "master";

  // Network fallbacks below — cap them so a slow/unreachable remote can't
  // hang a sync command like `del -b` for minutes.
  const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
    Promise.race([
      p,
      new Promise<T>((_, reject) =>
        setTimeout(() => reject(new Error("timeout")), ms)
      ),
    ]);

  // 1) "git remote show origin" usually contains: "HEAD branch: main"
  try {
    const r = await withTimeout(git(["remote", "show", "origin"], cwd), 2000);
    const m = r.stdout.match(/HEAD branch:\s+(.+)\s*$/m);
    const branch = m?.[1] ? clean(m[1]) : "";
    if (branch) return branch;
  } catch {}

  // 4) Ask the remote directly (requires network access; ignore if blocked)
  try {
    const r = await withTimeout(
      git(["ls-remote", "--symref", "origin", "HEAD"], cwd),
      2000
    );
    const m = r.stdout.match(/^ref:\s+refs\/heads\/([^\s]+)\s+HEAD/m);
    const branch = m?.[1] ? clean(m[1]) : "";
    if (branch) return branch;
  } catch {}

  throw new Error(
    "Could not determine default branch. Run `git remote set-head origin -a` to set it."
  );
};
