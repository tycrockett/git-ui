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

/**
 * Gets the default branch name (main/master) using multiple fallback strategies
 */
export const getDefaultBranch = async (cwd: string): Promise<string> => {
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

  // 1) Most reliable without depending on local origin/HEAD state:
  // "git remote show origin" usually contains: "HEAD branch: main"
  try {
    const r = await git(["remote", "show", "origin"], cwd);
    const m = r.stdout.match(/HEAD branch:\s+(.+)\s*$/m);
    const branch = m?.[1] ? clean(m[1]) : "";
    if (branch) return branch;
  } catch {}

  // 4) Ask the remote directly (requires network access; ignore if blocked)
  try {
    const r = await git(["ls-remote", "--symref", "origin", "HEAD"], cwd);
    const m = r.stdout.match(/^ref:\s+refs\/heads\/([^\s]+)\s+HEAD/m);
    const branch = m?.[1] ? clean(m[1]) : "";
    if (branch) return branch;
  } catch {}

  throw new Error("No default branch found");
};
