import type { FullCommandContext } from "../../../types/commands";

export const portsCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const command = context.args[0];
  if (command === "list") {
    if (context.add) {
      context.add({ type: "metadata", key: "ports" });
    }
  } else if (command === "close") {
    const port = context.args[1];
    if (!port) {
      throw new Error("No port provided");
    }
    await window.cli.run(`kill -9 ${port}`, [], context.directory);
    if (context.add) {
      context.add({
        type: "message",
        key: "portsClose",
        message: `Closed port ${port}`,
      });
    }
  } else {
    throw new Error("Invalid command");
  }
};
