import type { FullCommandContext } from "../../../types/commands";
import { exec } from "../../git/gitUtils";

export const terminalCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const directory = context.directory;
  // Escape single quotes in directory path for shell: ' -> '\''
  const escapedDir = directory.replace(/'/g, "'\\''");
  const script = `tell application "Terminal" to do script "cd '${escapedDir}'"`;
  await exec(context, "osascript", ["-e", script]);
  if (context.add) {
    context.add({
      type: "message",
      key: "terminal",
      message: `Opened terminal at ${directory}`,
    });
  }
};
