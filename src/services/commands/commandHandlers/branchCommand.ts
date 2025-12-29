import type { FullCommandContext } from "../../../types/commands";
import { getFlags } from "../../git/gitUtils";
import { exec } from "../../git/gitUtils";
import {
  checkoutBranch,
  newBranch,
  renameBranch,
  prune,
  update,
  stash,
} from "../../git/gitBranchOperations";
import { getBranches, getCurrentBranch } from "../../git/gitOperations";
import { getDefaultBranch } from "../../git/gitRepositoryOperations";
import { hasRemoteBranch } from "../../git/gitRemoteOperations";
import { gitStatus } from "../../git/gitOperations";

const apply = async (context: FullCommandContext): Promise<void> => {
  await exec(context, `git stash apply`, []);
};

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

  if (flags.includes("--rename")) {
    await renameBranch(context);
  } else if (flags.includes("-u") || flags.includes("--update")) {
    await update(context);
  } else if (flags.includes("--stash")) {
    await stash(context);
    if (context.add) {
      context.add({
        type: "message",
        key: "stash",
        message: "Stashed changes",
      });
    }
  } else if (flags.includes("--apply")) {
    await apply(context);
    if (context.add) {
      context.add({
        type: "message",
        key: "apply",
        message: "Applied changes",
      });
    }
  } else if (flags.includes("-s") || flags.includes("--status")) {
    const result = await gitStatus(context);
    if (context.add) {
      context.add({ type: "status", key: "gitStatus", result });
    }
  } else if (flags.includes("-d") || flags.includes("--delete")) {
    const currentBranch = await getCurrentBranch(context.directory);
    const defaultBranch = await getDefaultBranch(context.directory);
    if (context.args.includes("-r") || context.args.includes("--remote")) {
      await exec(context, `git push origin -d ${currentBranch}`, []);
    } else {
      await exec(context, `git checkout ${defaultBranch}`, []);
      await exec(context, `git branch -D ${currentBranch}`, []);
    }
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
