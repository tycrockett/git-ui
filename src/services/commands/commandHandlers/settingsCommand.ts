import type { FullCommandContext } from "../../../types/commands";

export const settingsCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const command = context.args[0];
  const key = context.args[1];
  const valueArg = context.args[2];
  if (command === "set") {
    let value: string | boolean = valueArg;
    if (valueArg === "true" || valueArg === "false") {
      value = valueArg === "true" ? true : false;
    }
    context.setSettings({
      ...context.settings,
      [key]: value,
    });
    if (context.add) {
      context.add({
        type: "message",
        key: "set",
        message: `Set "${key}" to ${value}`,
      });
    }
  } else if (command === "list") {
    if (context.add) {
      context.add({
        type: "output",
        key: "settings",
        result: context.settings,
      });
    }
  }
};
