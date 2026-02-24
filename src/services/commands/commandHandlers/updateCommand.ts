import type { FullCommandContext } from "../../../types/commands";
import { update, merge } from "../../git/gitBranchOperations";
import { fetch } from "../../git/gitRemoteOperations";
import { getFlag } from "../../git/gitUtils";

export const updateCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const mergeFlag = getFlag(context, "--merge", "-m");
  if (mergeFlag.present && mergeFlag.value) {
    await merge(context, mergeFlag.value);
    return;
  }

  const isFetch =
    context.args.includes("--fetch") || context.args.includes("-f");

  if (isFetch) {
    await fetch(context);
  } else {
    await update(context);
  }
};

