import { useEffect, useState } from "react";
import { isInGit } from "../services/git";

interface GitStatusState {
  message: string;
  inGit?: boolean;
  branches?: any;
  gitStatus?: any;
}

export const useGitStatus = (directory: string) => {
  const [status, setStatus] = useState<GitStatusState>({ message: "" });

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
  };

  useEffect(() => {
    void getStatus();
  }, [directory]);

  return { status, setStatus, getStatus };
};
