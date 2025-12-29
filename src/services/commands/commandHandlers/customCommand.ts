import type { FullCommandContext } from "../../../types/commands";

export const executeCustomCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const command = context.command;
  if (command.startsWith("/") && command in context.settings.commands) {
    await window.cli.run(
      context.settings.commands[command],
      context.args,
      context.directory
    );
  }
};
