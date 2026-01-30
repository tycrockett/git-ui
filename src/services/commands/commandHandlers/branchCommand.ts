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
    if (flags.includes("-n") || flags.includes("--new")) {
      await newBranch(context);
    } else {
      await checkoutBranch(context, branchName);
      if (context.add) {
        context.add({
          type: "message",
          key: "checkout",
          message: `Switched to branch ${branchName}`,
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
