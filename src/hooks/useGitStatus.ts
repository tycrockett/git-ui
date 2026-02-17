import { useEffect, useRef, useState } from "react";
import { isInGit, getBranches } from "../services/git";

interface GitStatusState {
  message: string;
  inGit?: boolean;
  branches?: any;
  gitStatus?: any;
}

export const useGitStatus = (directory: string) => {
  const [status, setStatus] = useState<GitStatusState>({ message: "" });
  const [branchesLoading, setBranchesLoading] = useState(false);
  const prevDirRef = useRef(directory);

  // When directory changes, clear stale branches and mark as loading
  useEffect(() => {
    if (prevDirRef.current !== directory) {
      prevDirRef.current = directory;
      setBranchesLoading(true);
      setStatus((prev) => ({ ...prev, branches: undefined }));
    }
  }, [directory]);

  // Clear loading once branches arrive
  useEffect(() => {
    if (branchesLoading && status.branches !== undefined) {
      setBranchesLoading(false);
    }
  }, [status.branches, branchesLoading]);

  const getStatus = async () => {
    if (!directory) return;
    const isInGitResult = await isInGit(directory);
    if (!isInGitResult) {
      setStatus((prev) => ({ ...prev, message: "", inGit: false }));
      return;
    }
    const statusResult = await window.cli.run(
      "git diff --shortstat",
      [],
      directory
    );
    setStatus((prev) => ({
      ...prev,
      inGit: true,
      message:
        statusResult.stdout.trim() || "Nothing to commit, working tree clean",
    }));

    try {
      const branches = await getBranches(directory);
      setStatus((prev) => ({ ...prev, branches }));
    } catch {
      // ignore branch fetch errors
    }
  };

  useEffect(() => {
    void getStatus();
  }, [directory]);

  return { status, setStatus, getStatus, branchesLoading };
};
