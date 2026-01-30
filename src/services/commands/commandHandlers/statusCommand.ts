import type { FullCommandContext } from "../../../types/commands";
import { gitStatus, getBranchDiffStats } from "../../git/gitOperations";

export const statusCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const result = await gitStatus(context);
  const all = context.args.includes("--all");
  if (all) {
    result.branchStats = await getBranchDiffStats(context.directory);
  }
  if (context.add) {
    context.add({ type: "status", key: "gitStatus", result });
  }
};

