import type { FullCommandContext } from "../../../types/commands";
import { update } from "../../git/gitBranchOperations";
import { fetch } from "../../git/gitRemoteOperations";

export const updateCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const isFetch =
    context.args.includes("--fetch") || context.args.includes("-f");

  if (isFetch) {
    await fetch(context);
  } else {
    await update(context);
  }
};

