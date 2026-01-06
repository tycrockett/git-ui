import type { FullCommandContext } from "../../../types/commands";
import { aiCommitMessage } from "../../git/gitCommitOperations";

export const aiCommand = async (context: FullCommandContext): Promise<void> => {
  const command = context.args[0];
  if (command === "message") {
    if (context.add) {
      context.add({
        type: "message",
        key: "aiCommitMessage",
        message: "AI is generating a commit message...",
      });
    }
    await aiCommitMessage(context);
  } else {
    throw new Error("Invalid command");
  }
};
