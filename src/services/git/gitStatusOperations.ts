import type { BranchStatus } from "../../types/app";
import { getDefaultBranch } from "./gitRepositoryOperations";

const empty = (): BranchStatus => ({
  exists: true,
  inGit: false,
  branch: null,
  detached: false,
  hasCommits: false,
  dirty: false,
  staged: false,
  untracked: false,
  conflicted: false,
  hasRemote: false,
  ahead: 0,
  behind: 0,
});

/**
 * Single-spawn branch status for a directory via `git status --porcelain=v2
 * --branch`. We only read header lines and entry-line prefixes (never file
 * paths), so it's robust to odd filenames. Not-a-repo, a vanished directory, or
 * any other git failure all collapse to `{ inGit: false }`.
 */
export const getBranchStatus = async (
  directory: string
): Promise<BranchStatus> => {
  let res: any;
  try {
    res = await window.cli.git(
      ["status", "--porcelain=v2", "--branch"],
      directory
    );
  } catch {
    return { ...empty(), exists: false };
  }
  // `__cliError` means git couldn't run here at all (cwd gone); `notGitRepo`
  // means the directory exists but isn't a repo.
  if (!res || res.__cliError) return { ...empty(), exists: false };
  if (res.notGitRepo) return empty();

  const status: BranchStatus = { ...empty(), inGit: true, hasCommits: true };

  for (const line of (res.stdout || "").split("\n")) {
    if (!line) continue;
    if (line.startsWith("# branch.oid ")) {
      if (line.slice("# branch.oid ".length).trim() === "(initial)") {
        status.hasCommits = false;
      }
    } else if (line.startsWith("# branch.head ")) {
      const head = line.slice("# branch.head ".length).trim();
      if (head === "(detached)") {
        status.detached = true;
        status.branch = null;
      } else {
        status.branch = head;
      }
    } else if (line.startsWith("# branch.upstream ")) {
      status.hasRemote = true;
    } else if (line.startsWith("# branch.ab ")) {
      const m = line.match(/branch\.ab \+(-?\d+) -(-?\d+)/);
      if (m) {
        status.ahead = parseInt(m[1], 10) || 0;
        status.behind = parseInt(m[2], 10) || 0;
      }
    } else if (line.startsWith("1 ") || line.startsWith("2 ")) {
      // Ordinary changed / renamed entry. Field 1 is the XY code: X = staged
      // (index), Y = unstaged (worktree); "." means unmodified in that slot.
      status.dirty = true;
      const xy = line.split(" ")[1] || "..";
      if (xy[0] && xy[0] !== ".") status.staged = true;
    } else if (line.startsWith("u ")) {
      status.dirty = true;
      status.conflicted = true;
    } else if (line.startsWith("? ")) {
      status.untracked = true;
      status.dirty = true;
    }
  }

  return status;
};

export type FileChange = "new" | "changed";

// getDefaultBranch is a four-command resolver with network fallbacks, and the
// answer never changes for a checkout. Held for the life of the window.
const defaultBranchCache = new Map<string, string>();

/**
 * What this branch does to each file, keyed by repo-relative path. Diffing the
 * merge-base against the worktree (no second ref) folds committed and
 * uncommitted work into one pass; untracked files come from status. Anything
 * that fails -- no repo, no default branch, no commits -- yields no marks
 * rather than an error.
 */
export const getChangedFiles = async (
  directory: string
): Promise<Record<string, FileChange>> => {
  const out: Record<string, FileChange> = {};
  if (!directory) return out;

  const read = async (args: string[]): Promise<string> => {
    try {
      const res: any = await window.cli.git(args, directory);
      return res && !res.__cliError && !res.notGitRepo ? res.stdout || "" : "";
    } catch {
      return "";
    }
  };

  let base = "";
  try {
    let branch = defaultBranchCache.get(directory);
    if (branch === undefined) {
      branch = await getDefaultBranch(directory);
      defaultBranchCache.set(directory, branch);
    }
    base = (await read(["merge-base", branch, "HEAD"])).trim();
  } catch {
    base = "";
  }

  const [diff, status] = await Promise.all([
    base ? read(["diff", "--name-status", "-M", base, "--"]) : Promise.resolve(""),
    read(["status", "--porcelain"]),
  ]);

  for (const line of diff.split("\n")) {
    if (!line) continue;
    const parts = line.split("\t");
    const code = parts[0]?.[0];
    const file = parts[parts.length - 1];
    // A deleted file has nothing left to point a node at.
    if (!code || !file || code === "D") continue;
    out[file] = code === "A" ? "new" : "changed";
  }

  for (const line of status.split("\n")) {
    if (line.startsWith("?? ")) out[line.slice(3).trim()] = "new";
  }

  return out;
};
