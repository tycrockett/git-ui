import type { CommandContext } from "./gitUtils";
import { exec, gitCommand } from "./gitUtils";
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
  if (context.add) {
    context.add({ type: "git-message", key: "gitFetching", message: "Fetching", icon: "fetching" });
  }
  await exec(context, `git fetch -p`, []);
  if (context.add) {
    context.add({ type: "git-message", key: "gitFetch", message: "Fetched", icon: "fetch" });
  }
};

/**
 * Pushes current branch to remote, setting upstream if needed
 */
export const push = async (context: CommandContext, force = false): Promise<void> => {
  const pushCmd = force ? "git push --force" : "git push";
  const currentBranch = await getCurrentBranch(context.directory);
  const hasRemote = await hasRemoteBranch(currentBranch, context.directory);
  const verb = force ? "Force pushing" : "Pushing";
  const pastVerb = force ? "Force pushed" : "Pushed";
  const count = parseInt(await gitCommand(["rev-list", "--count", "HEAD", "--not", "--remotes"], context.directory), 10) || 0;
  const summary = count === 0 ? "nothing new" : `${count} commit${count === 1 ? "" : "s"}`;

  if (!hasRemote) {
    if (context.add) {
      context.add({
        type: "git-message",
        key: "settingUpstream",
        message: `Setting Upstream for ${currentBranch}`,
        icon: "upstream",
      });
    }
    await exec(context, `git push${force ? " --force" : ""} --set-upstream origin ${currentBranch}`, []);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitSetUpstream",
        message: `Set Upstream ${currentBranch}`,
        icon: "upstream",
      });
    }

    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitPushing",
        message: `${verb} ${currentBranch}`,
        icon: "pushing",
      });
    }
    await exec(context, pushCmd, []);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitPush",
        message: `${pastVerb} ${currentBranch}`,
        detail: summary,
        icon: "push",
      });
    }
  } else {
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitPushing",
        message: `${verb} ${currentBranch}`,
        icon: "pushing",
      });
    }
    await exec(context, pushCmd, []);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitPush",
        message: `${pastVerb} ${currentBranch}`,
        detail: summary,
        icon: "push",
      });
    }
  }
};
