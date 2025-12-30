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

const openGithub = async (context: FullCommandContext): Promise<void> => {
  const currentBranch = await getCurrentBranch(context.directory);
  const base = await exec(
    context,
    `git config remote.origin.url | cut -f2 -d. | tr ':' /`,
    []
  );
  const trimmedBase = base.stdout.trim();
  const url = `"https://github.${trimmedBase}/compare/${currentBranch}?expand=1"`;
  await exec(context, "open", [url]);
};

export const branchCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const branchName = context.args[0];
  const flags = getFlags(context);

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
  } else if (flags.includes("--rename")) {
    await renameBranch(context);
  } else if (context.args.includes("-p") || context.args.includes("--prune")) {
    await prune(context);
  } else if (flags.includes("-r") || flags.includes("--remote")) {
    await openGithub(context);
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
