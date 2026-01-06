import type { FullCommandContext } from "../../../types/commands";

export const portsCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const command = context.args[0];
  
  // If no command or "list", show ports
  if (!command || command === "list") {
    if (context.add) {
      context.add({ type: "metadata", key: "ports" });
    }
  } else if (command === "kill") {
    const port = context.args[1];
    if (!port) {
      throw new Error("No port provided");
    }
    // Extract port number (remove colon prefix if present)
    const portNumber = port.startsWith(":") ? port.slice(1) : port;
    // Find and kill the process using the port
    await window.cli.run(
      `lsof -ti:${portNumber} | xargs kill -9`,
      [],
      context.directory
    );
    if (context.add) {
      context.add({
        type: "message",
        key: "portsKill",
        message: `Killed port ${port}`,
      });
    }
  } else {
    throw new Error("Invalid command");
  }
};
