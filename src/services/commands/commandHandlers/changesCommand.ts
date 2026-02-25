import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openChangesAtom } from "../../../stores/editorStore";
import { changesCommitAtom, loadChangedFilesAtom } from "../../../stores/changesStore";
import { getFlag } from "../../git/gitUtils";

export const changesCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  const commitFlag = getFlag(context, "--commit", "-c");

  if (commitFlag.present) {
    // Explicit commit mode
    store.set(changesCommitAtom, commitFlag.value ?? "HEAD");
  } else {
    // Working tree mode, but fall back to HEAD if no working tree changes
    const result = await window.cli.git(["status", "--porcelain"], context.directory);
    const hasChanges = (result.stdout || "").trim().length > 0;
    store.set(changesCommitAtom, hasChanges ? null : "HEAD");
  }

  store.set(openChangesAtom);
  // Force reload files (tab may already be open with stale data)
  store.set(loadChangedFilesAtom);
};
