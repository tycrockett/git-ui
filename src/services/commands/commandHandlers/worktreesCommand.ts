import type { FullCommandContext } from "../../../types/commands";
import {
  getWorktreeList,
  getWorktreeContext,
} from "../../git/gitWorktreeOperations";

export type WorktreeEntry = {
  path: string;
  branch: string | null;
  lastCommit: string;
  dirtyCount: number;
  isMain: boolean;
  isCurrent: boolean;
};

export const worktreesCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const [worktrees, wtContext] = await Promise.all([
    getWorktreeList(context.directory),
    getWorktreeContext(context.directory),
  ]);

  const entries: WorktreeEntry[] = await Promise.all(
    worktrees.map(async (wt) => {
      let lastCommit = "";
      let dirtyCount = 0;

      try {
        const logResult = await window.cli.git(
          ["log", "-1", "--format=%h %s"],
          wt.path
        );
        lastCommit = (logResult.stdout || "").trim();
      } catch {
        // ignore
      }

      try {
        const statusResult = await window.cli.git(
          ["status", "--porcelain"],
          wt.path
        );
        const lines = (statusResult.stdout || "").trim();
        dirtyCount = lines ? lines.split("\n").length : 0;
      } catch {
        // ignore
      }

      return {
        path: wt.path,
        branch: wt.branch,
        lastCommit,
        dirtyCount,
        isMain: wt.path === wtContext.mainRepoPath,
        isCurrent: wt.path === context.directory,
      };
    })
  );

  context.add?.({
    type: "output",
    key: "worktreeList",
    result: { worktrees: entries, currentDir: context.directory },
  });
};
