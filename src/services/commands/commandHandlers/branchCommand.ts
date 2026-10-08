import { getDefaultStore } from "jotai";
import type { FullCommandContext } from "../../../types/commands";
import { gitStatusRefreshTriggerAtom } from "../../../stores/gitStatusTriggerStore";
import { openWebAtom } from "../../../stores/editorStore";
import { getFlags, getFlag, getPrForBranch } from "../../git/gitUtils";
import { exec } from "../../git/gitUtils";
import {
  checkoutBranch,
  newBranch,
  renameBranch,
  prune,
  traceBranches,
} from "../../git/gitBranchOperations";
import { getBranches, getCurrentBranch } from "../../git/gitOperations";
import { hasRemoteBranch, fetch } from "../../git/gitRemoteOperations";
import { getDefaultBranch } from "../../git/gitRepositoryOperations";
import {
  branchHasWorktree,
  createWorktree,
  createBranchWithWorktree,
  type CreatedWorktree,
  getWorktreeContext,
  getWorktreeForBranch,
  getWorktreeList,
  removeWorktree,
} from "../../git/gitWorktreeOperations";

const branchArg = (context: FullCommandContext): string | undefined =>
  context.args.find((a) => !a.startsWith("-"));

const directoryExists = async (path: string): Promise<boolean> => {
  try {
    await window.cli.run("ls", [], path);
    return true;
  } catch {
    return false;
  }
};

export const deleteBranch = async (context: FullCommandContext): Promise<void> => {
  const deleteRemote =
    context.args.includes("-r") || context.args.includes("--remote");
  const dirExists = await directoryExists(context.directory);

  // If directory is gone (e.g. worktree manually deleted), find the main repo
  // and resolve the branch from the worktree list
  if (!dirExists) {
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

    const worktrees = await getWorktreeList(fallbackDir);
    const staleWorktree = worktrees.find((wt) => wt.path === context.directory);

    if (!staleWorktree?.branch) {
      throw new Error(`Could not determine branch for missing directory ${context.directory}`);
    }

    const branchToDelete = staleWorktree.branch;
    const wtContext = await getWorktreeContext(fallbackDir);
    const mainDir = wtContext.mainRepoPath;
    const mainContext = { ...context, directory: mainDir };

    await exec(mainContext, "git worktree prune", []);

    const updatedTabs = tabs.filter(
      (tab: { path: string }) => tab.path !== context.directory
    );
    context.setSettings({ ...context.settings, tabs: updatedTabs });
    context.setDirectory(mainDir);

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

  // `del <name> -b` must delete <name>, not whatever is checked out.
  const branchToDelete =
    branchArg(context) || (await getCurrentBranch(context.directory));
  const defaultBranch = await getDefaultBranch(context.directory);

  const verify =
    context.args.includes("-v") || context.args.includes("--verify");
  if (verify) {
    await fetch(context);
    if (await hasRemoteBranch(branchToDelete, context.directory)) {
      if (context.add) {
        context.add({
          type: "error",
          key: "verifyRemote",
          message: `'${branchToDelete}' still has a remote origin — not deleting. Use 'del ${branchToDelete} -b' to delete anyway.`,
        });
      }
      return;
    }
  }

  if (deleteRemote) {
    await exec(context, `git push origin -d ${branchToDelete}`, []);
    return;
  }

  // Check if branch has a worktree (separate from main repo)
  const worktreeInfo = await branchHasWorktree(branchToDelete, context.directory);

  if (worktreeInfo.hasWorktree && worktreeInfo.path) {
    const worktreePath = worktreeInfo.path;
    const wtContext = await getWorktreeContext(context.directory);
    const mainDir = wtContext.mainRepoPath;
    const inWorktree = wtContext.isWorktree;

    // Remove the worktree and delete the branch. Switches to the main repo
    // first when we're standing inside the worktree being removed. Reports its
    // own outcome and never throws, so it can be safely deferred behind a modal;
    // false tells the caller its optimistic tab removal has to be undone.
    const performDeletion = async (): Promise<boolean> => {
      const mainContext = { ...context, directory: mainDir };
      try {
        if (inWorktree) {
          context.setDirectory(mainDir);
        }
        try {
          await removeWorktree(mainContext, worktreePath, true);
        } catch {
          await exec(mainContext, "git worktree prune", []);
        }
        await exec(mainContext, `git branch -D ${branchToDelete}`, []);
        if (context.add) {
          context.add({
            type: "message",
            key: "removeWorktree",
            message: `Removed worktree at ${worktreePath} and deleted branch ${branchToDelete}`,
          });
        }
        return true;
      } catch (error) {
        if (context.add) {
          context.add({
            type: "error",
            key: "removeWorktree",
            message: error instanceof Error ? error.message : String(error),
          });
        }
        return false;
      } finally {
        // When gated behind the modal this runs after the command's post-run
        // git refresh, so refresh the branch list explicitly.
        getDefaultStore().set(gitStatusRefreshTriggerAtom, (prev: number) => prev + 1);
      }
    };

    // Defer to the close-tab choice so the user chooses how the worktree tab
    // closes: "Close all" tears down the workspace, "Close tab" leaves it as an
    // orphan, "Cancel" aborts the deletion entirely.
    if (context.requestCloseTab) {
      const tabName = worktreePath.split("/").pop() || branchToDelete;
      context.requestCloseTab({ name: tabName, path: worktreePath }, performDeletion);
      return;
    }

    // No UI bridge (e.g. outside the app) — fall back to immediate deletion.
    const tabs = (context.settings.tabs || []).map((t: any) =>
      typeof t === "string" ? { name: t.split("/").pop() || t, path: t } : t
    ).filter((tab: { path: string }) => tab.path !== worktreePath);
    context.setSettings({ ...context.settings, tabs });
    await performDeletion();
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

export const openCommand = async (context: FullCommandContext): Promise<void> => {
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

  let prUrl: string | null = null;
  if (isGitHub) {
    // gh resolves branch -> PR (git alone can't); no PR, or no gh on PATH, falls
    // through to the create-PR page. Any state is fair game here — unlike the
    // footer icon, jumping to a merged PR is still what you asked for.
    prUrl = (await getPrForBranch(context.directory))?.url || null;
    compareUrl = `${webUrl}/compare/${currentBranch}?expand=1`;
  } else {
    // GitLab / self-hosted: /-/tree/branch?ref_type=heads
    compareUrl = `${webUrl}/-/tree/${currentBranch}?ref_type=heads`;
  }

  const target = prUrl || compareUrl;
  // Long form only — `-b` is `--branch` in the verb-first vocabulary.
  if (getFlags(context).includes("--browser")) {
    await exec(context, "open", [`"${target}"`]);
    return;
  }
  getDefaultStore().set(openWebAtom, target);
};

// Pruning fetch (git fetch -p) drops stale remote-tracking refs, so the
// follow-up hasRemoteBranch check — and the dropdown's cloud icon, which the
// post-command refresh rederives from `git branch -r` — reflect the real
// remote state rather than a deleted upstream we still had cached locally.
export const fetchCommand = async (context: FullCommandContext): Promise<void> => {
  const currentBranch = await getCurrentBranch(context.directory);
  await fetch(context);
  const hasRemote = await hasRemoteBranch(currentBranch, context.directory);
  if (context.add) {
    context.add({
      type: "message",
      key: "branchFetch",
      message: hasRemote
        ? `'${currentBranch}' still has a remote origin`
        : `'${currentBranch}' has no remote origin`,
    });
  }
};

export const newCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const branchName = branchArg(context);
  const flags = getFlags(context);
  const wantsWorktree = flags.includes("--worktree") || flags.includes("-w");

  if (!wantsWorktree) {
    if (!branchName) {
      throw new Error("new requires a branch name — try 'new <name> -b'");
    }
    await newBranch(context, branchName);
    return;
  }

  const wantsBranch = flags.includes("--branch") || flags.includes("-b");
  let targetBranch: string;
  let created: CreatedWorktree;

  if (branchName) {
    targetBranch = branchName;
    if (wantsBranch) {
      const parent = getFlag(context, "--parent");
      created = await createBranchWithWorktree(context, branchName, parent.value);
    } else {
      created = await createWorktree(context, branchName);
    }
  } else {
    // No branch name — create worktree for the current branch
    targetBranch = await getCurrentBranch(context.directory);
    const wtContext = await getWorktreeContext(context.directory);

    if (wtContext.isWorktree) {
      throw new Error(`Already in a worktree for '${targetBranch}'`);
    }

    const defaultBranch = await getDefaultBranch(context.directory);
    if (targetBranch === defaultBranch) {
      throw new Error(`Cannot create worktree for default branch '${targetBranch}'`);
    }

    // git refuses to check out a branch in two worktrees — move main to default first
    await exec(context, `git checkout ${defaultBranch}`, []);
    created = await createWorktree(context, targetBranch);
  }
  const worktreePath = created.path;

  // Auto-add worktree to tabs and cd in a single setSettings call
  // (separate setDirectory + setSettings would race — the second overwrites the first)
  const tabs = [...(context.settings.tabs || [])].map((t: any) =>
    typeof t === "string" ? { name: t.split("/").pop() || t, path: t } : t
  );
  // No color — a worktree reads as part of its repo via the sidebar's repo-name
  // badge (WorkspacesPanel), which looks the parent's color up live.
  tabs.push({
    name: worktreePath.split("/").pop() || targetBranch,
    path: worktreePath,
  });
  context.setSettings({ ...context.settings, directory: worktreePath, tabs });

  if (context.add) {
    context.add({
      type: "message",
      key: "worktree",
      message:
        `Created worktree at ${worktreePath}` +
        (created.setupFailed.length ? ` — setup failed: ${created.setupFailed.join(", ")}` : ""),
    });
  }
};

export const goCommand = async (
  context: FullCommandContext
): Promise<void> => {
  if (getFlags(context).includes("--default")) {
    const defaultBranch = await getDefaultBranch(context.directory);
    if (context.add) {
      context.add({
        type: "message",
        key: "defaultBranch",
        message: `Default branch is: ${defaultBranch}`,
      });
    }
    return;
  }

  const branchName = branchArg(context);
  if (!branchName) {
    throw new Error("go requires a branch name — 'list' shows the branches");
  }

  const result = await checkoutBranch(context, branchName);
  if (result.path) {
    context.setDirectory(result.path);
  }
  if (context.add) {
    const branches = await getBranches(result.path || context.directory);
    context.add({ type: "status", key: "branches", result: branches });
  }
};

export const renameCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const newName = branchArg(context);
  if (!newName) {
    throw new Error("rename requires a new branch name");
  }

  const currentBranch = await getCurrentBranch(context.directory);
  const worktreePath = await getWorktreeForBranch(currentBranch, context.directory);

  await renameBranch(context, newName);

  if (!worktreePath) return;

  const newWorktreePath = worktreePath.replace(/\/[^/]+$/, `/${newName}`);
  await exec(context, `git worktree move "${worktreePath}" "${newWorktreePath}"`, []);

  const tabs = [...(context.settings?.tabs || [])].map((t: any) =>
    typeof t === "string" ? { name: t.split("/").pop() || t, path: t } : t
  );
  const tabIndex = tabs.findIndex((t) => t.path === worktreePath);
  if (tabIndex !== -1) {
    const oldBase = worktreePath.split("/").pop();
    const keepName = tabs[tabIndex].name !== oldBase;
    tabs[tabIndex] = {
      ...tabs[tabIndex],
      name: keepName ? tabs[tabIndex].name : newWorktreePath.split("/").pop() || newWorktreePath,
      path: newWorktreePath,
    };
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
};

export const pruneCommand = async (
  context: FullCommandContext
): Promise<void> => {
  await prune(context);
};

export const traceCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const currentBranch = await getCurrentBranch(context.directory);
  const trace = await traceBranches(context.directory);
  if (!context.add) return;

  if (trace.length === 0) {
    context.add({
      type: "message",
      key: "trace",
      message: `No ancestor branches found for ${currentBranch}`,
    });
    return;
  }

  const maxNameLen = Math.max(...trace.map((t) => t.name.length));
  const lines = trace.map((t) => {
    const pad = " ".repeat(maxNameLen - t.name.length);
    const label = t.distance === 1 ? "commit" : "commits";
    return `  ${t.name}${pad}  ${t.distance} ${label} behind`;
  });
  context.add({
    type: "direct",
    key: "trace",
    message: `${currentBranch}\n${lines.join("\n")}`,
  });
};

export const listBranches = async (
  context: FullCommandContext
): Promise<void> => {
  const branches = await getBranches(context.directory);
  if (context.add) {
    context.add({ type: "status", key: "branches", result: branches });
  }
};
