import { useCallback, useEffect, useRef, useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import { isInGit, getBranches } from "../services/git";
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
  hasChanges?: boolean;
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

const countLines = (content: string): number => {
  if (!content) return 0;
  let count = 0;
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) count++;
  }
  if (!content.endsWith("\n")) count++;
  return count;
};

const countUntrackedLines = async (dir: string): Promise<number> => {
  try {
    const res = await window.cli.run(
      "git ls-files --others --exclude-standard",
      [],
      dir
    );
    const files = (res.stdout || "").split("\n").filter(Boolean);
    if (files.length === 0) return 0;
    const sep = dir.endsWith("/") ? "" : "/";
    const counts = await Promise.all(
      files.map(async (rel) => {
        try {
          const content = await window.file.read(`${dir}${sep}${rel}`);
          return typeof content === "string" ? countLines(content) : 0;
        } catch {
          return 0;
        }
      })
    );
    return counts.reduce((a, b) => a + b, 0);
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
  // until the refresh completes to avoid a flash of empty content)
  const prevDirRef = useRef(directory);
  useEffect(() => {
    if (prevDirRef.current !== directory) {
      prevDirRef.current = directory;
      setBranchesLoading(true);
    }
  }, [directory]);

  // Clear loading once branches arrive
  useEffect(() => {
    if (branchesLoading && status.branches !== undefined) {
      setBranchesLoading(false);
    }
  }, [status.branches, branchesLoading]);

  const getStatus = async () => {
    const dir = directory;
    if (!dir) return;
    const isInGitResult = await isInGit(dir);
    if (currentDirRef.current !== dir) return;
    if (!isInGitResult) {
      setStatus((prev) => ({ ...prev, message: "", inGit: false }));
      return;
    }
    const statusResult = await window.cli.run(
      "git diff --shortstat",
      [],
      dir
    );
    if (currentDirRef.current !== dir) return;

    const porcelain = await window.cli.run("git status --porcelain", [], dir);
    if (currentDirRef.current !== dir) return;
    const hasChanges = porcelain.stdout.trim().length > 0;

    setStatus((prev) => ({
      ...prev,
      inGit: true,
      hasChanges,
      message:
        statusResult.stdout.trim() || "Nothing to commit, working tree clean",
    }));

    try {
      const branches = await getBranches(dir);
      if (currentDirRef.current !== dir) return;
      setStatus((prev) => ({ ...prev, branches }));

      const defaultBranch: string | undefined = branches?.defaultBranch;
      const current: string | undefined = branches?.current;
      let baseRef: string | undefined;
      if (defaultBranch && current && current !== defaultBranch) {
        const originRef = `origin/${defaultBranch}`;
        const originExists = await window.cli
          .run(`git rev-parse --verify --quiet ${originRef}`, [], dir)
          .then(() => true)
          .catch(() => false);
        baseRef = originExists ? originRef : defaultBranch;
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
  useDirectoryWatch(directory || null, onExternalChange, 500);

  return { status, setStatus, getStatus, branchesLoading };
};
