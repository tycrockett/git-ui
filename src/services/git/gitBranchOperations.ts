import type { CommandContext } from "./gitUtils";
import { exec, gitCommand, getFlag } from "./gitUtils";
import { getBranches, getCurrentBranch } from "./gitOperations";
import { getDefaultBranch } from "./gitRepositoryOperations";
import { push, hasRemoteBranch } from "./gitRemoteOperations";
import { getWorktreeContext, getWorktreeForBranch, findBranchLocation } from "./gitWorktreeOperations";

export type CheckoutResult = {
  action: "checkout" | "cd-to-worktree" | "cd-to-main";
  path?: string;
};

/**
 * Checks out a branch, or returns path to switch to if branch has a worktree
 */
export const checkoutBranch = async (
  context: CommandContext,
  branch: string
): Promise<CheckoutResult> => {
  // 1. Get worktree context
  const wtContext = await getWorktreeContext(context.directory);
  const defaultBranch = await getDefaultBranch(context.directory);

  // 2. If in worktree and switching to main/default, cd to main repo
  if (wtContext.isWorktree && branch === defaultBranch) {
    return { action: "cd-to-main", path: wtContext.mainRepoPath };
  }

  // 3. Check if target branch has worktree
  const wtPath = await getWorktreeForBranch(branch, context.directory);
  if (wtPath) {
    return { action: "cd-to-worktree", path: wtPath };
  }

  // 4. Normal checkout
  await exec(context, `git checkout ${branch}`, []);
  return { action: "checkout" };
};

/**
 * Creates a new branch from a parent branch
 */
export const newBranch = async (context: CommandContext): Promise<void> => {
  const defaultBranch = await getDefaultBranch(context.directory);
  const parentFlag = getFlag(context, "--parent");
  const parent = parentFlag.value || defaultBranch;
  await exec(context, `git branch ${context.args[0]} ${parent}`, []);
  await exec(context, `git checkout ${context.args[0]}`, []);
};

/**
 * Renames the current branch to newName
 */
export const renameBranch = async (
  context: CommandContext,
  newName: string
): Promise<void> => {
  const currentBranch = await getCurrentBranch(context.directory);
  const hasRemote = await hasRemoteBranch(currentBranch, context.directory);

  // First rename the local branch
  await exec(context, `git branch -m ${newName}`, []);
  if (context.add) {
    context.add({
      type: "message",
      key: "renameBranch",
      message: `Renamed branch ${currentBranch} to ${newName}`,
    });
  }

  // If there's a remote branch, delete the old one and push the new one
  if (hasRemote) {
    await exec(context, `git push origin --delete ${currentBranch}`, []);
    if (context.add) {
      context.add({
        type: "message",
        key: "deleteRemoteBranch",
        message: `Deleted remote branch ${currentBranch}`,
      });
    }
    await exec(context, `git push origin -u ${newName}`, []);
    if (context.add) {
      context.add({
        type: "message",
        key: "renameRemoteBranch",
        message: `Renamed remote branch ${currentBranch} to ${newName}`,
      });
    }
  }
};

/**
 * Prunes local branches that don't have remotes
 */
export const prune = async (context: CommandContext): Promise<void> => {
  const branches = await getBranches(context.directory);
  const localBranches = branches.list.filter(
    (item: { hasRemote: boolean }) => !item.hasRemote
  );
  const defaultBranch = await getDefaultBranch(context.directory);
  if (!defaultBranch) {
    throw new Error("No default branch found");
  }
  await checkoutBranch(context, defaultBranch);
  for (const branch of localBranches) {
    if (branch.name === defaultBranch) {
      continue;
    }
    await exec(context, `git branch -d ${branch.name}`, []);
  }
};

/**
 * Returns number of commits local branch is ahead of its remote, or null if no remote
 */
const commitsAheadOfRemote = async (
  branch: string,
  directory: string
): Promise<number | null> => {
  if (!(await hasRemoteBranch(branch, directory))) return null;
  try {
    const out = await gitCommand(
      ["rev-list", "--count", `origin/${branch}..HEAD`],
      directory
    );
    return parseInt(out, 10) || 0;
  } catch {
    return null;
  }
};

/**
 * Updates current branch from another branch (default or specified).
 * Checkout fromBranch, pull origin main, checkout back, merge fromBranch.
 */
export const update = async (context: CommandContext): Promise<void> => {
  const currentBranch = await getCurrentBranch(context.directory);

  let fromBranch = getFlag(context, "--from").value;

  if (!fromBranch) {
    fromBranch = await getDefaultBranch(context.directory);
  }

  if (fromBranch === currentBranch) {
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitPulling",
        message: `Pulling ${fromBranch}`,
        icon: "pulling",
      });
    }
    await exec(context, `git pull origin ${fromBranch}`, []);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitPull",
        message: `Pulled ${fromBranch}`,
        icon: "pull",
      });
    }
    return;
  }
  
  const fromLocation = await findBranchLocation(fromBranch, context.directory);

  if (fromLocation.checkedOut && fromLocation.path) {
    // Pull fromBranch in its own directory (no checkout needed)
    const pullContext = { ...context, directory: fromLocation.path };
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitPulling",
        message: `Pulling ${fromBranch}`,
        icon: "pulling",
      });
    }
    await exec(pullContext, `git pull origin ${fromBranch}`, []);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitPull",
        message: `Pulled ${fromBranch}`,
        icon: "pull",
      });
    }
  } else {
    // No worktree — use original checkout-pull-checkout flow
    await exec(context, `git checkout ${fromBranch}`, []);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitCheckout-1",
        message: `Checked out ${fromBranch}`,
        icon: "checkout",
      });
    }

    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitPulling",
        message: `Pulling ${fromBranch}`,
        icon: "pulling",
      });
    }
    await exec(context, `git pull origin ${fromBranch}`, []);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitPull",
        message: `Pulled ${fromBranch}`,
        icon: "pull",
      });
    }
    await exec(context, `git checkout ${currentBranch}`, []);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitCheckout-2",
        message: `Checked out ${currentBranch}`,
        icon: "checkout",
      });
    }
  }

  // Merge (always from current directory)
  if (context.add) {
    context.add({
      type: "git-message",
      key: "gitMerging",
      message: `Merging ${fromBranch} into ${currentBranch}`,
      icon: "merging",
    });
  }
  await exec(context, `git merge ${fromBranch}`, []);
  if (context.add) {
    context.add({
      type: "git-message",
      key: "gitMerge",
      message: `Merged ${fromBranch} into ${currentBranch}`,
      icon: "merge",
    });
  }

  const shouldPush = context.args.some(
    (arg) => arg === "--push" || arg === "-p"
  );
  if (shouldPush) {
    const ahead = await commitsAheadOfRemote(currentBranch, context.directory);
    if (ahead === null || ahead > 0) {
      await push(context);
    }
  }
};

/**
 * Traces back all branches whose tips are in the ancestry of HEAD.
 * Returns branches sorted by commit distance (closest first).
 */
export const traceBranches = async (
  directory: string
): Promise<{ name: string; distance: number }[]> => {
  const [currentBranch, branches] = await Promise.all([
    getCurrentBranch(directory),
    getBranches(directory),
  ]);

  const others = branches.list
    .map((b) => b.name)
    .filter((name) => name !== currentBranch);

  // Check ancestry and distance in parallel
  const results = await Promise.all(
    others.map(async (name) => {
      try {
        await window.cli.git(
          ["merge-base", "--is-ancestor", name, "HEAD"],
          directory
        );
      } catch {
        return null; // not an ancestor
      }
      try {
        const out = await gitCommand(
          ["rev-list", "--count", `${name}..HEAD`],
          directory
        );
        const distance = parseInt(out, 10) || 0;
        if (distance === 0) return null; // same commit as HEAD, not interesting
        return { name, distance };
      } catch {
        return null;
      }
    })
  );

  return results
    .filter((r): r is { name: string; distance: number } => r !== null)
    .sort((a, b) => a.distance - b.distance);
};

/**
 * Merges a branch into the current branch, reporting conflicts if any.
 */
export const merge = async (
  context: CommandContext,
  branch: string
): Promise<void> => {
  const currentBranch = await getCurrentBranch(context.directory);
  if (context.add) {
    context.add({
      type: "git-message",
      key: "gitMerging",
      message: `Merging ${branch} into ${currentBranch}`,
      icon: "merging",
    });
  }
  try {
    await exec(context, `git merge ${branch}`, []);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitMerge",
        message: `Merged ${branch} into ${currentBranch}`,
        icon: "merge",
      });
    }
  } catch {
    // Merge failed — check for conflicted files
    const conflictOutput = await gitCommand(
      ["diff", "--name-only", "--diff-filter=U"],
      context.directory
    );
    const files = conflictOutput
      .split("\n")
      .map((f) => f.trim())
      .filter(Boolean);
    if (files.length > 0 && context.add) {
      context.add({
        type: "conflict",
        key: "mergeConflict",
        message: `Merge conflict: ${files.length} file${files.length > 1 ? "s" : ""} need resolution`,
        data: { files, directory: context.directory },
      });
    } else if (context.add) {
      context.add({
        type: "error",
        key: "mergeFailed",
        message: `Failed to merge ${branch} into ${currentBranch}`,
      });
    }
  }
};

/**
 * Stashes current changes
 */
export const stash = async (context: CommandContext): Promise<void> => {
  await exec(context, `git stash -u`, []);
};

