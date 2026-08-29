import type { FullCommandContext } from "../../../types/commands";
import { update, merge } from "../../git/gitBranchOperations";
import { fetch, push } from "../../git/gitRemoteOperations";
import { getFlag } from "../../git/gitUtils";

export const updateCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const mergeFlag = getFlag(context, "--merge", "-m");
  if (mergeFlag.present) {
    if (!mergeFlag.value) {
      context.add?.({
        type: "error",
        key: "mergeNoBranch",
        message: "sync --merge requires a branch, e.g. sync --merge=main",
      });
      return;
    }
    await merge(context, mergeFlag.value);
    return;
  }

  if (context.args.includes("--fetch") || context.args.includes("-f")) {
    await fetch(context);
    return;
  }

  const merged = await update(context);

  if (
    merged &&
    (context.args.includes("--push") || context.args.includes("-p"))
  ) {
    await push(context, context.args.includes("--force"));
  }
};
