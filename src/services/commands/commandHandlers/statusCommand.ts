import type { FullCommandContext } from "../../../types/commands";
import { gitStatus } from "../../git/gitOperations";

export const statusCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const result = await gitStatus(context);
  if (context.add) {
    context.add({ type: "status", key: "gitStatus", result });
  }
};

