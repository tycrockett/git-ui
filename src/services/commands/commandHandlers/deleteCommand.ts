import type { FullCommandContext } from "../../../types/commands";
import { exec } from "../../git/gitUtils";
import { getCurrentBranch } from "../../git/gitOperations";
import { getDefaultBranch } from "../../git/gitRepositoryOperations";

export const deleteCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const currentBranch = await getCurrentBranch(context.directory);
  const defaultBranch = await getDefaultBranch(context.directory);
  if (context.args.includes("-r") || context.args.includes("--remote")) {
    await exec(context, `git push origin -d ${currentBranch}`, []);
  } else {
    await exec(context, `git checkout ${defaultBranch}`, []);
    await exec(context, `git branch -D ${currentBranch}`, []);
  }
};

