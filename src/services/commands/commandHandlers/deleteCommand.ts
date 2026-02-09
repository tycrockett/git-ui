import type { FullCommandContext } from "../../../types/commands";
import { exec } from "../../git/gitUtils";
import { getCurrentBranch } from "../../git/gitOperations";
import { getDefaultBranch } from "../../git/gitRepositoryOperations";
import { checkoutBranch } from "../../git/gitBranchOperations";
import {
  branchHasWorktree,
  getWorktreeContext,
  removeWorktree,
} from "../../git/gitWorktreeOperations";

export const deleteCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const branchToDelete = await getCurrentBranch(context.directory);
  const defaultBranch = await getDefaultBranch(context.directory);

  if (context.args.includes("-r") || context.args.includes("--remote")) {
    await exec(context, `git push origin -d ${branchToDelete}`, []);
    return;
  }

  // Check if branch has a worktree (separate from main repo)
  const worktreeInfo = await branchHasWorktree(branchToDelete, context.directory);

  if (worktreeInfo.hasWorktree && worktreeInfo.path) {
    const force =
      context.args.includes("--force") || context.args.includes("-f");
    if (!force) {
      if (context.add) {
        context.add({
          type: "error",
          key: "deleteWarning",
          message: `Branch has worktree at ${worktreeInfo.path}. Use --force to delete both.`,
        });
      }
      return;
    }

    // If in the worktree being deleted, cd to main first and run remaining commands there
    const wtContext = await getWorktreeContext(context.directory);
    if (wtContext.isWorktree) {
      context.setDirectory(wtContext.mainRepoPath);
      // Create a new context with the main repo path for subsequent commands
      const mainContext = { ...context, directory: wtContext.mainRepoPath };

      // Remove the worktree first (from main repo)
      await removeWorktree(mainContext, worktreeInfo.path, true);
      if (context.add) {
        context.add({
          type: "message",
          key: "removeWorktree",
          message: `Removed worktree at ${worktreeInfo.path}`,
        });
      }

      // Delete branch from main repo - no need to checkout, just delete
      await exec(mainContext, `git branch -D ${branchToDelete}`, []);
      return;
    }

    // Not in worktree, just remove worktree and continue
    await removeWorktree(context, worktreeInfo.path, true);
    if (context.add) {
      context.add({
        type: "message",
        key: "removeWorktree",
        message: `Removed worktree at ${worktreeInfo.path}`,
      });
    }
    // Delete the branch (worktree is gone, so branch is not checked out anywhere)
    await exec(context, `git branch -D ${branchToDelete}`, []);
    return;
  }

  // No worktree - standard deletion: checkout default branch first, then delete
  const result = await checkoutBranch(context, defaultBranch);
  if (result.path) {
    context.setDirectory(result.path);
    const targetContext = { ...context, directory: result.path };
    await exec(targetContext, `git branch -D ${branchToDelete}`, []);
  } else {
    await exec(context, `git branch -D ${branchToDelete}`, []);
  }
};

