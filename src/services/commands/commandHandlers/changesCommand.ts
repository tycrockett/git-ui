import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openChangesAtom } from "../../../stores/editorStore";
import { changesCommitAtom, loadChangedFilesAtom } from "../../../stores/changesStore";
import { getFlag } from "../../git/gitUtils";

/** Find merge-base between HEAD and the default branch, return "base..HEAD" range. */
async function getBranchDiffRange(dir: string): Promise<string | null> {
  for (const base of ["main", "master"]) {
    try {
      const result = await window.cli.git(["merge-base", "HEAD", base], dir);
      const hash = result.stdout?.trim();
      if (hash) return `${hash}..HEAD`;
    } catch {
      // Try next base branch
    }
  }
  return null;
}

export const changesCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  const commitFlag = getFlag(context, "--commit", "-c");
  const sinceFlag = getFlag(context, "--since", "-s");

  if (sinceFlag.present && sinceFlag.value) {
    // Explicit range: from <hash> to HEAD
    store.set(changesCommitAtom, `${sinceFlag.value}..HEAD`);
  } else if (commitFlag.present) {
    if (commitFlag.value) {
      // Explicit commit hash
      store.set(changesCommitAtom, commitFlag.value);
    } else {
      context.add?.({
        type: "error",
        key: "changesError",
        message: "Usage: changes --commit <hash>",
      });
      return;
    }
  } else {
    // Working tree mode, but fall back to branch diff if no working tree changes
    const result = await window.cli.git(["status", "--porcelain"], context.directory);
    const hasChanges = (result.stdout || "").trim().length > 0;
    if (hasChanges) {
      store.set(changesCommitAtom, null);
    } else {
      const range = await getBranchDiffRange(context.directory);
      store.set(changesCommitAtom, range ?? "HEAD");
    }
  }

  store.set(openChangesAtom);
  // Force reload files (tab may already be open with stale data)
  store.set(loadChangedFilesAtom);
};
