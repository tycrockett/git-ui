import type { FullCommandContext } from "../../../types/commands";
import type { CommandHandler } from "../../../types/commands";

export const helpCommand = async (
  context: FullCommandContext,
  mainCommands: Record<string, CommandHandler>
): Promise<void> => {
  const commandName = context.args[0];

  // If no command specified, list all commands (like cmds list)
  if (!commandName) {
    const mainList = Object.keys(mainCommands).map((item: string) => ({
      name: item,
      type: mainCommands[item].type,
    }));

    const custom = Object.keys(context.settings.commands || {}).map(
      (item: string) => ({
        name: item,
        value: context.settings.commands[item],
      })
    );

    const result = {
      main: mainList,
      custom: custom,
    };

    if (context.add) {
      context.add({ type: "output", key: "cmds", result });
    }
  } else {
    // Show help for the specified command
    if (context.add) {
      context.add({ type: "help", key: commandName, id: Date.now() });
    }
  }
};
