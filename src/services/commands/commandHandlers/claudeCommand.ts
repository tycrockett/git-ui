import type { FullCommandContext } from "../../../types/commands";

export const claudeCommand = async (
  context: FullCommandContext
): Promise<void> => {
  try {
    const sessionId = await window.cli.interactive.start(
      "claude",
      context.args,
      context.directory
    );

    if (context.add) {
      context.add({
        type: "interactive",
        key: "claude",
        sessionId: sessionId.sessionId,
      });
    }
  } catch (error: any) {
    if (context.add) {
      context.add({
        type: "error",
        key: "claude",
        message: `Failed to start Claude CLI: ${error.message}`,
      });
    }
  }
};
