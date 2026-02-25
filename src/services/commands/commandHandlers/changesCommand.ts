import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openChangesAtom } from "../../../stores/editorStore";
import { changesCommitAtom } from "../../../stores/changesStore";
import { getFlag } from "../../git/gitUtils";

export const changesCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();
  const commitFlag = getFlag(context, "--commit", "-c");

  // Set commit mode: null for working tree, hash for specific commit
  // --commit with no value defaults to HEAD
  store.set(changesCommitAtom, commitFlag.present ? (commitFlag.value ?? "HEAD") : null);
  store.set(openChangesAtom);
};
