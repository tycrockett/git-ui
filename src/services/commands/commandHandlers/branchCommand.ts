import type { FullCommandContext } from "../../../types/commands";
import { getFlags, getFlag } from "../../git/gitUtils";
import { exec } from "../../git/gitUtils";
import {
  checkoutBranch,
  newBranch,
  renameBranch,
  prune,
} from "../../git/gitBranchOperations";
import { getBranches, getCurrentBranch } from "../../git/gitOperations";
import { hasRemoteBranch } from "../../git/gitRemoteOperations";
import { getDefaultBranch } from "../../git/gitRepositoryOperations";
import {
  createWorktree,
  createBranchWithWorktree,
  getWorktreeForBranch,
} from "../../git/gitWorktreeOperations";

const openRemoteCompare = async (context: FullCommandContext): Promise<void> => {
  const currentBranch = await getCurrentBranch(context.directory);
  const hasRemote = await hasRemoteBranch(currentBranch, context.directory);

  if (!hasRemote) {
    if (context.add) {
      context.add({
        type: "error",
        key: "remote",
        message: `No remote branch found for '${currentBranch}'`,
      });
    }
    return;
  }

  const remoteUrl = (await exec(context, `git config --get remote.origin.url`, [])).stdout.trim();
  
  // Convert SSH or HTTPS URL to web URL
  let webUrl = remoteUrl
    .replace(/^git@([^:]+):/, 'https://$1/')  // git@host:org/repo -> https://host/org/repo
    .replace(/\.git$/, '');                    // remove .git suffix
  
  // Detect provider and build compare URL
  let compareUrl: string;
  const host = new URL(webUrl).hostname;
  const isGitHub = host === 'github.com' || host.endsWith('.github.com');

  if (isGitHub) {
    // GitHub: /compare/branch?expand=1
    compareUrl = `${webUrl}/compare/${currentBranch}?expand=1`;
  } else {
    // GitLab / self-hosted: /-/tree/branch?ref_type=heads
    compareUrl = `${webUrl}/-/tree/${currentBranch}?ref_type=heads`;
  }
  
  await exec(context, "open", [`"${compareUrl}"`]);
};

export const branchCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const branchName = context.args[0];
  const flags = getFlags(context);
  const rename = getFlag(context, "--rename");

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
  } else if (rename.value) {
    const currentBranch = await getCurrentBranch(context.directory);
    const worktreePath = await getWorktreeForBranch(currentBranch, context.directory);

    await renameBranch(context, rename.value);

    if (worktreePath) {
      const newWorktreePath = worktreePath.replace(/\/[^/]+$/, `/${rename.value}`);
      await exec(context, `git worktree move "${worktreePath}" "${newWorktreePath}"`, []);

      const tabs = [...(context.settings?.tabs || [])].map((t: any) =>
        typeof t === "string" ? { name: t.split("/").pop() || t, path: t } : t
      );
      const tabIndex = tabs.findIndex((t) => t.path === worktreePath);
      if (tabIndex !== -1) {
        tabs[tabIndex] = { ...tabs[tabIndex], path: newWorktreePath };
        context.setSettings({ ...context.settings, tabs });
      }

      if (context.directory === worktreePath) {
        context.setDirectory(newWorktreePath);
      }

      if (context.add) {
        context.add({
          type: "message",
          key: "renameWorktree",
          message: `Moved worktree to ${newWorktreePath}`,
        });
      }
    }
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
        const parent = getFlag(context, "--parent");
        worktreePath = await createBranchWithWorktree(context, branchName, parent.value);
      } else {
        worktreePath = await createWorktree(context, branchName);
      }
      context.setDirectory(worktreePath);

      // Auto-add worktree to tabs
      const tabs = [...(context.settings.tabs || [])].map((t: any) =>
        typeof t === "string" ? { name: t.split("/").pop() || t, path: t } : t
      );
      tabs.push({ name: worktreePath.split("/").pop() || branchName, path: worktreePath });
      context.setSettings({ ...context.settings, tabs });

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
