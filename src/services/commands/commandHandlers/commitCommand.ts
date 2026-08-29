import type { FullCommandContext } from "../../../types/commands";
import { commit } from "../../git/gitCommitOperations";

// `commit`, `undo` and `amend` all land in commit(), which branches on
// context.command rather than on a flag.
export const commitCommand = async (
  context: FullCommandContext
): Promise<void> => {
  await commit(context);
};

export const undoCommand = commitCommand;
export const amendCommand = commitCommand;
