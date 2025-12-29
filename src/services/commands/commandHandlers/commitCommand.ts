import type { FullCommandContext } from "../../../types/commands";
import { commit } from "../../git/gitCommitOperations";

export const commitCommand = async (
  context: FullCommandContext
): Promise<void> => {
  await commit(context);
};
