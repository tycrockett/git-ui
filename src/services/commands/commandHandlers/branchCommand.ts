import type { FullCommandContext } from "../../../types/commands";
import { getFlags } from "../../git/gitUtils";
import { exec } from "../../git/gitUtils";
import {
  checkoutBranch,
  newBranch,
  renameBranch,
  prune,
} from "../../git/gitBranchOperations";
import { getBranches, getCurrentBranch } from "../../git/gitOperations";
import { getDefaultBranch } from "../../git/gitRepositoryOperations";
import {
  createWorktree,
  createBranchWithWorktree,
} from "../../git/gitWorktreeOperations";

const openRemoteCompare = async (context: FullCommandContext): Promise<void> => {
  const currentBranch = await getCurrentBranch(context.directory);
  const remoteUrl = (await exec(context, `git config --get remote.origin.url`, [])).stdout.trim();
  
  // Convert SSH or HTTPS URL to web URL
  let webUrl = remoteUrl
    .replace(/^git@([^:]+):/, 'https://$1/')  // git@host:org/repo -> https://host/org/repo
    .replace(/\.git$/, '');                    // remove .git suffix
  
  // Detect provider and build compare URL
  let compareUrl: string;
  
  if (context.settings?.pwd?.[context.directory]?.remote === 'gitlab') {
    // GitLab: /-/tree/branch?ref_type=heads
    compareUrl = `${webUrl}/-/tree/${currentBranch}?ref_type=heads`;
  } else {
    // GitHub (default): /compare/branch?expand=1
    compareUrl = `${webUrl}/compare/${currentBranch}?expand=1`;
  }
  
  await exec(context, "open", [`"${compareUrl}"`]);
};

export const branchCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const branchName = context.args[0];
  const flags = getFlags(context);
  const renameTo = context.args
    .find((a) => a.startsWith("--rename="))
    ?.split("=", 2)[1];

  if (flags.includes("--default")) {
    const defaultBranch = await getDefaultBranch(context.directory);
    if (context.add) {
      context.add({
        type: "message",
        key: "defaultBranch",
        message: `Default branch is: ${defaultBranch}`,
      });
    }
    return;
  } else if (renameTo) {
    await renameBranch(context, renameTo);
    return;
  } else if (context.args.includes("-p") || context.args.includes("--prune")) {
    await prune(context);
  } else if (flags.includes("-r") || flags.includes("--remote")) {
    await openRemoteCompare(context);
  } else if (branchName) {
    const hasWorktreeFlag = flags.includes("--worktree") || flags.includes("-w");
    const isNewBranch = flags.includes("-n") || flags.includes("--new");

    if (hasWorktreeFlag) {
      let worktreePath: string;
      if (isNewBranch) {
        // Get parent branch from args if specified
        const parentArg = context.args
          .find((item: string) => item.startsWith("--parent="))
          ?.split("=")[1];
        worktreePath = await createBranchWithWorktree(context, branchName, parentArg);
      } else {
        worktreePath = await createWorktree(context, branchName);
      }
      context.setDirectory(worktreePath);
      if (context.add) {
        context.add({
          type: "message",
          key: "worktree",
          message: `Created worktree at ${worktreePath}`,
        });
      }
    } else if (isNewBranch) {
      await newBranch(context);
    } else {
      const result = await checkoutBranch(context, branchName);
      if (result.path) {
        context.setDirectory(result.path);
      }
      if (context.add) {
        const actionMessage =
          result.action === "cd-to-worktree"
            ? `Switched to worktree at ${result.path}`
            : result.action === "cd-to-main"
              ? `Switched to main repo at ${result.path}`
              : `Switched to branch ${branchName}`;
        context.add({
          type: "message",
          key: "checkout",
          message: actionMessage,
        });
      }
    }
  } else {
    const branches = await getBranches(context.directory);
    if (context.add) {
      context.add({ type: "status", key: "branches", result: branches });
    }
  }
};
