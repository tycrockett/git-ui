import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openChangesAtom } from "../../../stores/editorStore";
import {
  changesCommitAtom,
  changesDirAtom,
  changesPinnedAtom,
  loadChangedFilesAtom,
  resolveChangesModeAtom,
} from "../../../stores/changesStore";
import { settingsAtom } from "../../../stores/directoryStore";
import { getFlag } from "../../git/gitUtils";

export const changesCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  // Claim the mode for this directory, or loadChangedFiles reads it as stale and unpins.
  store.set(changesDirAtom, store.get(settingsAtom).directory);
  const commitFlag = getFlag(context, "--commit", "-c");
  const sinceFlag = getFlag(context, "--since", "-s");

  if (sinceFlag.present && sinceFlag.value) {
    // Explicit range: from <hash> to HEAD
    store.set(changesPinnedAtom, true);
    store.set(changesCommitAtom, `${sinceFlag.value}..HEAD`);
  } else if (commitFlag.present) {
    if (commitFlag.value) {
      // Explicit commit hash
      store.set(changesPinnedAtom, true);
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
    store.set(changesPinnedAtom, false);
    await store.set(resolveChangesModeAtom);
  }

  store.set(openChangesAtom);
  // Force reload files (tab may already be open with stale data)
  store.set(loadChangedFilesAtom);
};
