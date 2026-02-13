import type { FullCommandContext } from "../../../types/commands";
import { gitStatus, getBranchDiffStats } from "../../git/gitOperations";
import { exec, getFlag } from "../../git/gitUtils";
import { detectLanguage } from "../../../stores/editorStore";

export const statusCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const all = context.args.includes("--all");
  const show = getFlag(context, "--show", "-s");

  if (show.present) {
    let output = "";

    if (show.value) {
      // --show=<hash> or --show=<path>
      // Try as commit hash first
      let isCommitHash = false;
      try {
        const revParse = await exec(
          context,
          `git rev-parse --verify ${show.value}^{commit}`,
          []
        );
        const hash = revParse.stdout.trim();
        const diff = await exec(context, "git", [
          "diff",
          `${hash}~1`,
          hash,
        ]);
        output = diff.stdout.trim() || `No changes in commit ${show.value}`;
        isCommitHash = true;
      } catch {
        // Not a commit hash — treat as file path
        const staged = await exec(context, "git", [
          "diff",
          "--cached",
          "--",
          show.value,
        ]);
        const unstaged = await exec(context, "git", [
          "diff",
          "--",
          show.value,
        ]);

        if (staged.stdout.trim()) {
          output += "━━━ Staged changes ━━━\n" + staged.stdout + "\n";
        }
        if (unstaged.stdout.trim()) {
          if (output) output += "\n";
          output += "━━━ Unstaged changes ━━━\n" + unstaged.stdout;
        }
        if (!output) {
          output = `No changes for ${show.value}`;
        }
      }

      // For single-file path diffs, provide data for Monaco DiffEditor
      if (!isCommitHash && context.add) {
        let original = "";
        try {
          const headContent = await exec(context, "git", [
            "show",
            `HEAD:${show.value}`,
          ]);
          original = headContent.stdout;
        } catch {
          original = "";
        }

        let modified = "";
        try {
          const absolutePath = show.value.startsWith("/")
            ? show.value
            : `${context.directory}/${show.value}`;
          modified = await window.file.read(absolutePath);
        } catch {
          modified = "";
        }

        context.add({
          type: "diff",
          key: "statusShow",
          message: output.trim(),
          data: {
            original,
            modified,
            filePath: show.value,
            language: detectLanguage(show.value),
          },
        });
        return;
      }

      if (context.add) {
        context.add({ type: "diff", key: "statusShow", message: output.trim() });
      }
      return;
    } else {
      // --show with no value: show all diffs (existing behavior)
      const staged = await exec(context, "git", ["diff", "--cached"]);
      const unstaged = await exec(context, "git", ["diff"]);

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

