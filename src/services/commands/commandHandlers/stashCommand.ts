import type { FullCommandContext } from "../../../types/commands";
import { stash } from "../../git/gitBranchOperations";
import { exec, getFlags } from "../../git/gitUtils";

export const stashCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const flags = getFlags(context);
  const isHard = flags.includes("--hard");

  if (isHard) {
    await exec(context, "git", ["reset", "--hard"]);
    await exec(context, "git", ["clean", "-fd"]);
    if (context.add) {
      context.add({
        type: "message",
        key: "stash",
        message: "Reset complete (hard reset + clean)",
      });
    }
  } else if (context.args[0] === "apply") {
    await exec(context, `git stash apply`, []);
    if (context.add) {
      context.add({
        type: "message",
        key: "stash",
        message: "Applied stash",
      });
    }
  } else {
    await stash(context);
    if (context.add) {
      context.add({
        type: "message",
        key: "stash",
        message: "Stashed changes",
      });
    }
  }
};
