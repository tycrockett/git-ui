import type { FullCommandContext } from "../../../types/commands";
import { stash } from "../../git/gitBranchOperations";

export const stashCommand = async (
  context: FullCommandContext
): Promise<void> => {
  await stash(context);
  if (context.add) {
    context.add({
      type: "message",
      key: "stash",
      message: "Stashed changes",
    });
  }
};

