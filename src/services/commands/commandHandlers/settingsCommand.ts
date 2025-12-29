import type { FullCommandContext } from "../../../types/commands";

export const settingsCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const command = context.args[0];
  const key = context.args[1];
  let value = context.args[2];
  if (command === "set") {
    if (value === "true" || value === "false") {
      value = value === "true" ? true : false;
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
  }
};
