import type { FullCommandContext } from "../../../types/commands";
import { update, merge } from "../../git/gitBranchOperations";
import { push } from "../../git/gitRemoteOperations";

export const updateCommand = async (
  context: FullCommandContext
): Promise<void> => {
  await update(context);
};

export const mergeCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const branch = context.args.find((a) => !a.startsWith("-"));
  if (!branch) {
    throw new Error("merge requires a branch name");
  }
  await merge(context, branch);
};

export const pushCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const force =
    context.args.includes("--force") || context.args.includes("-f");
  await push(context, force);
};
