import type { FullCommandContext } from "../../../types/commands";
import { exec } from "../../git/gitUtils";

export const applyCommand = async (
  context: FullCommandContext
): Promise<void> => {
  await exec(context, `git stash apply`, []);
  if (context.add) {
    context.add({
      type: "message",
      key: "apply",
      message: "Applied changes",
    });
  }
};

