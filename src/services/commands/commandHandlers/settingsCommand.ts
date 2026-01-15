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

    // Handle per-directory settings: pwd.[property]
    if (key.startsWith("pwd.")) {
      const property = key.substring("pwd.".length);
      const currentPwd = { ...(context.settings.pwd || {}) };
      const dirSettings = { ...(currentPwd[context.directory] || {}) };

      if (valueArg === "" || valueArg === null || valueArg === undefined) {
        // Remove property if value is empty
        delete dirSettings[property];
        if (Object.keys(dirSettings).length === 0) {
          delete currentPwd[context.directory];
        } else {
          currentPwd[context.directory] = dirSettings;
        }
        if (context.add) {
          context.add({
            type: "message",
            key: "set",
            message: `Removed "${property}" for directory "${context.directory}"`,
          });
        }
      } else {
        // Add or update property
        dirSettings[property] = value;
        currentPwd[context.directory] = dirSettings;
        if (context.add) {
          context.add({
            type: "message",
            key: "set",
            message: `Set "${property}" to "${value}" for directory "${context.directory}"`,
          });
        }
      }

      context.setSettings({
        ...context.settings,
        pwd: currentPwd,
      });
      return;
    }

    // Handle custom commands: commands.[commandName]
    if (key.startsWith("commands.")) {
      let commandName = key.substring("commands.".length);
      
      // Auto-add '/' prefix if not present
      if (!commandName.startsWith("/")) {
        commandName = "/" + commandName;
      }
      
      const currentCommands = { ...(context.settings.commands || {}) };
      
      if (valueArg === "" || valueArg === null || valueArg === undefined) {
        // Remove command if value is empty
        delete currentCommands[commandName];
        if (context.add) {
          context.add({
            type: "message",
            key: "set",
            message: `Removed custom command "${commandName}"`,
          });
        }
      } else {
        // Add or update command
        currentCommands[commandName] = valueArg;
        if (context.add) {
          context.add({
            type: "message",
            key: "set",
            message: `Set custom command "${commandName}" to "${valueArg}"`,
          });
        }
      }
      
      context.setSettings({
        ...context.settings,
        commands: currentCommands,
      });
      return;
    }

    // Regular settings update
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
