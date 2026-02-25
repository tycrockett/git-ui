import { useEffect, useRef, useState } from "react";
import { useAtom } from "jotai";
import { isInGit, getBranches } from "../services/git";
import { gitStatusRefreshTriggerAtom } from "../stores/gitStatusTriggerStore";

interface GitStatusState {
  message: string;
  inGit?: boolean;
  branches?: any;
  gitStatus?: any;
  hasChanges?: boolean;
}

export const useGitStatus = (directory: string) => {
  const [status, setStatus] = useState<GitStatusState>({ message: "" });
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [refreshTrigger] = useAtom(gitStatusRefreshTriggerAtom);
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
    } catch {
      // ignore branch fetch errors
    }
  };

  useEffect(() => {
    void getStatus();
  }, [directory, refreshTrigger]);

  return { status, setStatus, getStatus, branchesLoading };
};
