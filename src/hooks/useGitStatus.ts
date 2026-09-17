import { useCallback, useEffect, useRef, useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import { getBranches } from "../services/git";
import { gitStatusRefreshTriggerAtom } from "../stores/gitStatusTriggerStore";
import { useDirectoryWatch } from "../common/useDirectoryWatch";

export interface LocStats {
  committed: { add: number; del: number };
  uncommitted: { add: number; del: number };
  all: { add: number; del: number };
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

// Summed per-commit numstat, not `git diff baseRef...HEAD` — the net diff cancels
// lines the branch added then deleted, so the count drops when you commit a deletion.
const safeChurn = async (
  baseRef: string,
  dir: string
): Promise<{ add: number; del: number }> => {
  try {
    // Trailing `--`: a repo with both a `main` ref and a `main` path is ambiguous.
    const res = await window.cli.run(
      `git log --numstat --format="" ${baseRef}..HEAD -- | awk '$1 ~ /^[0-9]+$/ {a+=$1; d+=$2} END {print a+0, d+0}'`,
      [],
      dir
    );
    const [add, del] = (res.stdout || "")
      .trim()
      .split(/\s+/)
      .map((n) => parseInt(n, 10) || 0);
    return { add: add || 0, del: del || 0 };
  } catch {
    return { add: 0, del: 0 };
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
        baseRef = defaultBranch;
      }
      const committedTask = baseRef
        ? safeChurn(baseRef, dir)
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
        locStats: { committed, uncommitted, all },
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

  return { status, setStatus, getStatus, branchesLoading };
};
