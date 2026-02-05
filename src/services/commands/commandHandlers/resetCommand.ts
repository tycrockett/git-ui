import type { FullCommandContext } from "../../../types/commands";
import { exec, getFlags } from "../../git/gitUtils";

export const resetCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const flags = getFlags(context);
  const isSoft = flags.includes("--soft") || flags.includes("-s");

  if (isSoft) {
    // Soft reset: stash all changes including untracked files
    await exec(context, "git", ["stash", "-u"]);
    if (context.add) {
      context.add({
        type: "message",
        key: "reset",
        message: "Stashed all changes (including untracked)",
      });
    }
  } else {
    // Hard reset: reset --hard and clean -fd
    await exec(context, "git", ["reset", "--hard"]);
    await exec(context, "git", ["clean", "-fd"]);
    if (context.add) {
      context.add({
        type: "message",
        key: "reset",
        message: "Reset complete (hard reset + clean)",
      });
    }
  }
};
