import type { FullCommandContext } from "../../../types/commands";
import { getFlags } from "../../git/gitUtils";
import { commitList } from "../../git/gitCommitOperations";
import { listBranches } from "./branchCommand";
import { listStashes } from "./stashCommand";

export const listCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const flags = getFlags(context);

  if (flags.includes("--commit") || flags.includes("-c")) {
    await commitList(context);
    return;
  }

  if (flags.includes("--stash") || flags.includes("-s")) {
    await listStashes(context);
    return;
  }

  await listBranches(context);
};
