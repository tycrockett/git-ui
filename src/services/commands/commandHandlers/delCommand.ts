import type { FullCommandContext } from "../../../types/commands";
import { getFlags } from "../../git/gitUtils";
import { deleteBranch } from "./branchCommand";
import { dropStash } from "./stashCommand";

// No prune flag here on purpose: deleting a branch with a worktree defers
// behind the close-tab choice, so a chained prune would run before the delete lands.
export const delCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const flags = getFlags(context);

  if (flags.includes("--stash") || flags.includes("-s")) {
    await dropStash(context);
    return;
  }

  await deleteBranch(context);
};
