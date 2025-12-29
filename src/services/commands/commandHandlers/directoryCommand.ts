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
  const directory = context.args[0];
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
