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
  store.set(changesCommitAtom, commitFlag.value ?? null);
  store.set(openChangesAtom);
};
