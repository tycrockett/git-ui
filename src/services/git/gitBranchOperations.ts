import type { CommandContext } from "./gitUtils";
import { exec } from "./gitUtils";
import { getBranches, getCurrentBranch } from "./gitOperations";
import { getDefaultBranch } from "./gitRepositoryOperations";
import { push, hasRemoteBranch } from "./gitRemoteOperations";

/**
 * Checks out a branch
 */
export const checkoutBranch = async (
  context: CommandContext,
  branch: string
): Promise<void> => {
  await exec(context, `git checkout ${branch}`, []);
};

/**
 * Creates a new branch from a parent branch
 */
export const newBranch = async (context: CommandContext): Promise<void> => {
  const defaultBranch = await getDefaultBranch(context.directory);
  const parentArg = context.args
    .find((item: string) => item.startsWith("--parent="))
    ?.split("=")[1];
  const parent = parentArg || defaultBranch;
  await exec(context, `git checkout ${parent}`, []);
  await exec(context, `git branch ${context.args[0]}`, []);
  await exec(context, `git checkout ${context.args[0]}`, []);
};

/**
 * Renames the current branch
 */
export const renameBranch = async (context: CommandContext): Promise<void> => {
  const currentBranch = await getCurrentBranch(context.directory);
  const newName = context.args[1];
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
 * Updates current branch from another branch (default or specified)
 */
export const update = async (context: CommandContext): Promise<void> => {
  const currentBranch = await getCurrentBranch(context.directory);

  let fromBranch = context.args
    .find((item: string) => item.startsWith("--from"))
    ?.split("=")[1];

  if (!fromBranch) {
    fromBranch = await getDefaultBranch(context.directory);
  }
  await checkoutBranch(context, fromBranch);
  if (context.add) {
    context.add({
      type: "git-message",
      key: "gitCheckoutDefault",
      message: `Checked out ${fromBranch}`,
    });
  }
  await exec(context, `git pull origin ${fromBranch}`, []);
  await checkoutBranch(context, currentBranch);
  if (context.add) {
    context.add({
      type: "git-message",
      key: "gitCheckout",
      message: `Checked out ${currentBranch}`,
    });
  }
  await exec(context, `git merge ${fromBranch}`, []);
  if (context.add) {
    context.add({
      type: "git-message",
      key: "gitCheckout",
      message: `Merged ${fromBranch} into ${currentBranch}`,
    });
  }
  await push(context);
};

/**
 * Stashes current changes
 */
export const stash = async (context: CommandContext): Promise<void> => {
  await exec(context, `git add .`, []);
  await exec(context, `git stash`, []);
};
