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
  const result = await window.cli.run(
    "git log --oneline --name-only --no-merges -5 " + args.join(" "),
    [],
    directory
  );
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

  // 1) Most reliable without depending on local origin/HEAD state:
  // "git remote show origin" usually contains: "HEAD branch: main"
  try {
    const r = await git(["remote", "show", "origin"], cwd);
    const m = r.stdout.match(/HEAD branch:\s+(.+)\s*$/m);
    const branch = m?.[1] ? clean(m[1]) : "";
    if (branch) return branch;
  } catch {}

  // 2) If origin/HEAD is a proper symref locally
  try {
    const r = await git(
      ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"],
      cwd
    );
    const ref = clean(r.stdout);
    if (ref.startsWith("origin/")) return ref.slice("origin/".length);
  } catch {}

  // 3) If rev-parse returns "origin/main" (but ignore "origin/HEAD" / "HEAD")
  try {
    const r = await git(["rev-parse", "--abbrev-ref", "origin/HEAD"], cwd);
    const ref = clean(r.stdout);
    if (ref.startsWith("origin/") && ref !== "origin/HEAD")
      return ref.slice("origin/".length);
  } catch {}

  // 4) Ask the remote directly (requires network access; ignore if blocked)
  try {
    const r = await git(["ls-remote", "--symref", "origin", "HEAD"], cwd);
    const m = r.stdout.match(/^ref:\s+refs\/heads\/([^\s]+)\s+HEAD/m);
    const branch = m?.[1] ? clean(m[1]) : "";
    if (branch) return branch;
  } catch {}

  // 5) Last fallback: detect common defaults locally
  try {
    const r = await git(["branch", "--list", "main"], cwd);
    if (clean(r.stdout)) return "main";
  } catch {}
  try {
    const r = await git(["branch", "--list", "master"], cwd);
    if (clean(r.stdout)) return "master";
  } catch {}

  throw new Error("No default branch found");
};
