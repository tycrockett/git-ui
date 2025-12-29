import type { FullCommandContext } from "../../types/commands";
import type { CommandHandler } from "../../types/commands";
import { gitCommand } from "../git/gitUtils";
import { executeCustomCommand } from "./commandHandlers/customCommand";

export const executeCommand = async (
  command: string,
  context: FullCommandContext,
  commands: Record<string, CommandHandler>
): Promise<void> => {
  if (command === "git") {
    const data = await gitCommand(context.args, context.directory);
    if (context.add) {
      context.add({ type: "message", key: "git", message: data });
    }
  } else if (command.startsWith("/") && command in context.settings.commands) {
    await executeCustomCommand(context);
  } else if (commands[command] && context.args.includes("--help")) {
    if (context.setResults) {
      context.setResults({
        ...context.setResults({}),
        [command]: { type: "help", key: command, id: Date.now() },
      });
    }
  } else if (commands[command]) {
    await commands[command].execute(context);
  }
};
