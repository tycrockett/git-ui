import type { FullCommandContext } from "../../../types/commands";
import { gitStatus, getBranchDiffStats } from "../../git/gitOperations";
import { exec } from "../../git/gitUtils";

export const statusCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const all = context.args.includes("--all");
  const show = context.args.includes("--show") || context.args.includes("-s");

  if (show) {
    // Show detailed diff with line-by-line changes
    const staged = await exec(context, "git", ["diff", "--cached"]);
    const unstaged = await exec(context, "git", ["diff"]);

    let output = "";
    if (staged.stdout.trim()) {
      output += "━━━ Staged changes ━━━\n" + staged.stdout + "\n";
    }
    if (unstaged.stdout.trim()) {
      if (output) output += "\n";
      output += "━━━ Unstaged changes ━━━\n" + unstaged.stdout;
    }
    if (!output) {
      output = "No changes to show";
    }

    if (context.add) {
      context.add({ type: "diff", key: "statusShow", message: output.trim() });
    }
    return;
  }

  const result = await gitStatus(context);
  if (all) {
    result.branchStats = await getBranchDiffStats(context.directory);
  }
  if (context.add) {
    context.add({ type: "status", key: "gitStatus", result });
  }
};

