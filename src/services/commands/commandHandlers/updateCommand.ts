import type { FullCommandContext } from "../../../types/commands";
import { update } from "../../git/gitBranchOperations";

export const updateCommand = async (
  context: FullCommandContext
): Promise<void> => {
  await update(context);
};

