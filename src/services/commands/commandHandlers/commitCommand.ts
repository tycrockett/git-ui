import type { FullCommandContext } from "../../../types/commands";
import { commit } from "../../git/gitCommitOperations";

// `commit` and `amend` both land in commit(), which branches on context.command
// rather than on a flag; `commit pop` branches on args[0].
export const commitCommand = async (
  context: FullCommandContext
): Promise<void> => {
  await commit(context);
};

export const amendCommand = commitCommand;
