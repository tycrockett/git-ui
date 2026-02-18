import type { FullCommandContext } from "../../../types/commands";
import { helpGroups } from "../helpMetadata";

export const helpCommand = async (
  context: FullCommandContext,
): Promise<void> => {
  const commandName = context.args[0];

  // If no command specified, show grouped help overview
  if (!commandName) {
    const custom = Object.keys(context.settings.commands || {}).map(
      (item: string) => ({
        name: item,
        value: context.settings.commands[item],
      })
    );

    const result = {
      groups: helpGroups,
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
