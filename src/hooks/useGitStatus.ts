import { useCallback, useEffect, useRef, useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import { getBranches } from "../services/git";
import { gitStatusRefreshTriggerAtom } from "../stores/gitStatusTriggerStore";
import { useDirectoryWatch } from "../common/useDirectoryWatch";

export interface LocStats {
  committed: { add: number; del: number };
  uncommitted: { add: number; del: number };
  all: { add: number; del: number };
  base?: string;
}

interface GitStatusState {
  message: string;
  inGit?: boolean;
  branches?: any;
  gitStatus?: any;
  locStats?: LocStats;
}

const parseShortstat = (text: string): { add: number; del: number } => {
  const addMatch = text.match(/(\d+) insertions?/);
  const delMatch = text.match(/(\d+) deletions?/);
  return {
    add: addMatch ? parseInt(addMatch[1], 10) : 0,
    del: delMatch ? parseInt(delMatch[1], 10) : 0,
  };
};

const safeShortstat = async (
  cmd: string,
  dir: string
): Promise<{ add: number; del: number }> => {
  try {
    const res = await window.cli.run(cmd, [], dir);
    return parseShortstat(res.stdout || "");
  } catch {
    return { add: 0, del: 0 };
  }
};

// A branch whose merge-base with HEAD is HEAD itself sits at or ahead of HEAD, so it can't be the parent.
const NEAREST_ANCESTOR_CMD = `head=$(git rev-parse HEAD)
for b in $(git for-each-ref --format='%(refname:short)' refs/heads); do
  mb=$(git merge-base "$b" HEAD) || continue
  [ "$mb" = "$head" ] && continue
  echo "$(git rev-list --count "$mb"..HEAD) $b"
done`;

const findBaseBranch = async (dir: string, defaultBranch: string): Promise<string> => {
  try {
    const res = await window.cli.run(NEAREST_ANCESTOR_CMD, [], dir);
    let best = defaultBranch;
    let bestCount = Infinity;
    let sawDefault = false;
    for (const line of (res.stdout || "").split("\n")) {
      const [countStr, name] = line.trim().split(" ");
      const count = parseInt(countStr, 10);
      if (!name || isNaN(count)) continue;
      if (name === defaultBranch) sawDefault = true;
      if (count < bestCount || (count === bestCount && name === defaultBranch)) {
        best = name;
        bestCount = count;
      }
    }
    // Default missing means it already contains HEAD, so nothing is committed beyond it.
    return sawDefault ? best : defaultBranch;
  } catch {
    return defaultBranch;
  }
};

const countUntrackedLines = async (dir: string): Promise<number> => {
  try {
    const res = await window.cli.run(
      "git ls-files -z --others --exclude-standard | xargs -0 cat 2>/dev/null | wc -l",
      [],
      dir
    );
    return parseInt((res.stdout || "").trim(), 10) || 0;
  } catch {
    return 0;
  }
};

export const useGitStatus = (directory: string) => {
  const [status, setStatus] = useState<GitStatusState>({ message: "" });
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [refreshTrigger] = useAtom(gitStatusRefreshTriggerAtom);
  const bumpRefresh = useSetAtom(gitStatusRefreshTriggerAtom);
  const currentDirRef = useRef(directory);
  currentDirRef.current = directory;
  const baseCacheRef = useRef<{ key: string; base: string } | null>(null);

  // When directory changes, mark branches as loading (keep stale data visible
  // until the refresh completes to avoid a flash of empty content). locStats is
  // the exception: wrong numbers read as real, so drop them until the refetch lands.
  const prevDirRef = useRef(directory);
  useEffect(() => {
    if (prevDirRef.current !== directory) {
      prevDirRef.current = directory;
      setBranchesLoading(true);
      setStatus((prev) => ({ ...prev, locStats: undefined }));
    }
  }, [directory]);

  // Clear loading once branches arrive — or once we know it's not a git repo.
  // Non-git dirs never set branches, so without the inGit check the loader hangs.
  useEffect(() => {
    if (branchesLoading && (status.branches !== undefined || status.inGit === false)) {
      setBranchesLoading(false);
    }
  }, [status.branches, status.inGit, branchesLoading]);

  const getStatus = async () => {
    const dir = directory;
    if (!dir) return;
    // Lightweight timing — flip on with localStorage.setItem("debugGitStatus","1")
    const debug =
      typeof localStorage !== "undefined" &&
      localStorage.getItem("debugGitStatus") === "1";
    const t0 = performance.now();
    const mark = (label: string) =>
      debug && console.log(`[gitStatus] ${label}: ${(performance.now() - t0).toFixed(0)}ms`);

    // These three are independent — run them in parallel. `git status
    // --porcelain` reports not-a-repo via `.notGitRepo`, so a separate isInGit
    // probe (two extra spawns) is unnecessary.
    let statusResult: any, porcelain: any, branches: any;
    try {
      [statusResult, porcelain, branches] = await Promise.all([
        window.cli.run("git diff --shortstat", [], dir),
        window.cli.run("git status --porcelain", [], dir),
        getBranches(dir).catch(() => undefined),
      ]);
    } catch {
      // Directory gone or git unavailable — treat as not-a-repo.
      setStatus((prev) => ({ ...prev, message: "", inGit: false, branches: undefined, locStats: undefined }));
      return;
    }
    mark("diff+status+branches (parallel)");
    if (currentDirRef.current !== dir) return;

    if (porcelain.notGitRepo) {
      setStatus((prev) => ({ ...prev, message: "", inGit: false, branches: undefined, locStats: undefined }));
      return;
    }

    setStatus((prev) => ({
      ...prev,
      inGit: true,
      message:
        statusResult.stdout.trim() || "Nothing to commit, working tree clean",
    }));

    try {
      if (currentDirRef.current !== dir) return;
      setStatus((prev) => ({ ...prev, branches }));

      const defaultBranch: string | undefined = branches?.defaultBranch;
      const current: string | undefined = branches?.current;
      let baseRef: string | undefined;
      if (defaultBranch && current && current !== defaultBranch) {
        const head = await window.cli.run("git rev-parse HEAD", [], dir).catch(() => undefined);
        const key = `${dir}\0${current}\0${head?.stdout?.trim() ?? ""}`;
        if (baseCacheRef.current?.key !== key) {
          baseCacheRef.current = { key, base: await findBaseBranch(dir, defaultBranch) };
        }
        baseRef = baseCacheRef.current.base;
      }
      const committedTask = baseRef
        ? safeShortstat(`git diff --shortstat ${baseRef}...HEAD`, dir)
        : Promise.resolve({ add: 0, del: 0 });
      const trackedTask = safeShortstat("git diff --shortstat HEAD", dir);
      const untrackedLinesTask = countUntrackedLines(dir);

      const [committed, tracked, untrackedLines] = await Promise.all([
        committedTask,
        trackedTask,
        untrackedLinesTask,
      ]);
      mark("locStats (committed/tracked/untracked)");
      if (currentDirRef.current !== dir) return;
      const uncommitted = {
        add: tracked.add + untrackedLines,
        del: tracked.del,
      };
      const all = {
        add: committed.add + uncommitted.add,
        del: committed.del + uncommitted.del,
      };
      setStatus((prev) => ({
        ...prev,
        locStats: { committed, uncommitted, all, base: baseRef },
      }));
    } catch {
      // ignore branch fetch errors
    }
  };

  useEffect(() => {
    void getStatus();
  }, [directory, refreshTrigger]);

  const onExternalChange = useCallback(() => {
    bumpRefresh((prev) => prev + 1);
  }, [bumpRefresh]);
  // fireOnMount=false: getStatus already runs via the [directory] effect above,
  // so the watcher only needs to react to *subsequent* external changes.
  useDirectoryWatch(directory || null, onExternalChange, 500, false, false);

  // locStats is dropped on a directory change and set by every completed fetch in a repo,
  // so missing stats in a repo mean the first count is still running.
  const locLoading = status.inGit !== false && !status.locStats;

  return { status, setStatus, getStatus, branchesLoading, locLoading };
};
