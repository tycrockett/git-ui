import type { CommandContext } from "./gitUtils";
import { exec } from "./gitUtils";
import { getCurrentBranch } from "./gitOperations";

/**
 * Checks if a branch exists on the remote
 */
export const hasRemoteBranch = async (
  currentBranch: string,
  directory: string
): Promise<boolean> => {
  try {
    await window.cli.run(
      `git show-branch remotes/origin/${currentBranch}`,
      [],
      directory
    );
    return true;
  } catch (err) {
    return false;
  }
};

/**
 * Fetches from remote with prune
 */
export const fetch = async (context: CommandContext): Promise<void> => {
  await exec(context, `git fetch -p`, []);
  if (context.add) {
    context.add({ type: "git-message", key: "gitFetch", message: "Fetched" });
  }
};

/**
 * Pushes current branch to remote, setting upstream if needed
 */
export const push = async (context: CommandContext): Promise<void> => {
  const currentBranch = await getCurrentBranch(context.directory);
  const hasRemote = await hasRemoteBranch(currentBranch, context.directory);
  if (!hasRemote) {
    await exec(context, `git push --set-upstream origin ${currentBranch}`, []);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitSetUpstream",
        message: `Set Upstream "${currentBranch}"`,
      });
    }
    await exec(context, `git push`, []);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitPush",
        message: `Pushed "${currentBranch}"`,
      });
    }
  } else {
    await exec(context, `git push`, []);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitPush",
        message: `Pushed "${currentBranch}"`,
      });
    }
  }
};
