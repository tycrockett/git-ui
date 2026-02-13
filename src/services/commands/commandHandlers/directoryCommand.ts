import type { FullCommandContext } from "../../../types/commands";
import { changeDirectory, ls } from "../../../utils/directoryUtils";

export const pwdCommand = async (
  context: FullCommandContext
): Promise<void> => {
  if (context.add) {
    context.add({ type: "message", key: "pwd", message: context.directory });
  }
};

export const cdCommand = async (context: FullCommandContext): Promise<void> => {
  let directory = context.args[0];
  if (!directory) {
    const home = await window.cli.run("echo", ["$HOME"], context.directory);
    directory = home.stdout.trim();
    context.setDirectory(directory);
    const result = await ls(directory);
    if (context.add) {
      context.add({ type: "status", key: "directoryList", result });
    }
    return;
  }
  const result = await changeDirectory(directory, context);
  if (context.add) {
    context.add({ type: "status", key: "directoryList", result });
  }
};

export const lsCommand = async (context: FullCommandContext): Promise<void> => {
  const result = await ls(context.directory);
  if (context.add) {
    context.add({ type: "status", key: "directoryList", result });
  }
};
