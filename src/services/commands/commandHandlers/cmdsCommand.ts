import type { FullCommandContext } from "../../../types/commands";
import type { CommandHandler } from "../../../types/commands";

export const cmdsCommand = async (
  context: FullCommandContext,
  mainCommands: Record<string, CommandHandler>
): Promise<void> => {
  if (context.args[0] === "list") {
    const mainList = Object.keys(mainCommands).map((item: string) => ({
      name: item,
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
  } else if (context.args[0] === "set") {
    const whitelist = ["/terminal", "/code", "/finder"];
    if (
      !whitelist.includes(context.args[1]) ||
      !context.args[2] ||
      !context.args[1].startsWith("/")
    ) {
      throw new Error(`Invalid set command: ${context.args[1]}`);
    }
    const key = context.args[1];
    const value = context.args[2];
    context.setSettings({
      ...context.settings,
      commands: { ...context.settings.commands, [key]: value },
    });
    if (context.add) {
      context.add({
        type: "message",
        key: "set",
        message: `Set ${key} to ${value}`,
        result: context.settings.commands?.[key],
      });
    }
  } else if (context.args[0] === "rm") {
    const key = context.args[1];
    const commands = { ...context.settings.commands };
    delete commands[key];
    context.setSettings({
      ...context.settings,
      commands,
    });
    if (context.add) {
      context.add({ type: "message", key: "rm", message: `Removed ${key}` });
    }
  }
};
