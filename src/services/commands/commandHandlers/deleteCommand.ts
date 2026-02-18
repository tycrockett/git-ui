import type { FullCommandContext } from "../../../types/commands";
import { exec } from "../../git/gitUtils";
import { getCurrentBranch } from "../../git/gitOperations";
import { getDefaultBranch } from "../../git/gitRepositoryOperations";
import { checkoutBranch } from "../../git/gitBranchOperations";
import {
  branchHasWorktree,
  getWorktreeContext,
  getWorktreeList,
  removeWorktree,
} from "../../git/gitWorktreeOperations";

const directoryExists = async (path: string): Promise<boolean> => {
  try {
    await window.cli.run("ls", [], path);
    return true;
  } catch {
    return false;
  }
};

export const deleteCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const dirExists = await directoryExists(context.directory);

  // If directory is gone (e.g. worktree manually deleted), find the main repo
  // and resolve the branch from the worktree list
  if (!dirExists) {
    // Find a working git directory — check other tabs, fall back to home
    const tabs = (context.settings.tabs || []).map((t: any) =>
      typeof t === "string" ? { name: t.split("/").pop() || t, path: t } : t
    );
    let fallbackDir: string | null = null;
    for (const tab of tabs) {
      if (tab.path !== context.directory && await directoryExists(tab.path)) {
        fallbackDir = tab.path;
        break;
      }
    }
    if (!fallbackDir) {
      fallbackDir = context.settings.home;
    }

    // Get worktree list from the fallback directory to find which branch was here
    const worktrees = await getWorktreeList(fallbackDir);
    const staleWorktree = worktrees.find((wt) => wt.path === context.directory);

    if (!staleWorktree?.branch) {
      throw new Error(`Could not determine branch for missing directory ${context.directory}`);
    }

    const branchToDelete = staleWorktree.branch;
    const wtContext = await getWorktreeContext(fallbackDir);
    const mainDir = wtContext.mainRepoPath;
    const mainContext = { ...context, directory: mainDir };

    // Prune stale worktree entry
    await exec(mainContext, "git worktree prune", []);

    // Remove tab
    const updatedTabs = tabs.filter(
      (tab: { path: string }) => tab.path !== context.directory
    );
    context.setSettings({ ...context.settings, tabs: updatedTabs });
    context.setDirectory(mainDir);

    // Delete the branch
    await exec(mainContext, `git branch -D ${branchToDelete}`, []);

    if (context.add) {
      context.add({
        type: "message",
        key: "removeWorktree",
        message: `Pruned stale worktree and deleted branch ${branchToDelete}`,
      });
    }
    return;
  }

  const branchToDelete = await getCurrentBranch(context.directory);
  const defaultBranch = await getDefaultBranch(context.directory);

  if (context.args.includes("-r") || context.args.includes("--remote")) {
    await exec(context, `git push origin -d ${branchToDelete}`, []);
    return;
  }

  // Check if branch has a worktree (separate from main repo)
  const worktreeInfo = await branchHasWorktree(branchToDelete, context.directory);

  if (worktreeInfo.hasWorktree && worktreeInfo.path) {
    // Auto-remove tab for this worktree if one exists
    const tabs = (context.settings.tabs || []).map((t: any) =>
      typeof t === "string" ? { name: t.split("/").pop() || t, path: t } : t
    ).filter(
      (tab: { path: string }) => tab.path !== worktreeInfo.path
    );
    context.setSettings({ ...context.settings, tabs });

    const wtContext = await getWorktreeContext(context.directory);
    const mainDir = wtContext.mainRepoPath;
    const mainContext = { ...context, directory: mainDir };

    if (wtContext.isWorktree) {
      context.setDirectory(mainDir);
    }

    // Remove worktree — if directory is already gone, just prune
    try {
      await removeWorktree(mainContext, worktreeInfo.path, true);
    } catch {
      await exec(mainContext, "git worktree prune", []);
    }

    if (context.add) {
      context.add({
        type: "message",
        key: "removeWorktree",
        message: `Removed worktree at ${worktreeInfo.path}`,
      });
    }

    await exec(mainContext, `git branch -D ${branchToDelete}`, []);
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
