import type { FullCommandContext } from "../../../types/commands";
import { gitStatus, getBranchDiffStats } from "../../git/gitOperations";
import { exec, getFlag } from "../../git/gitUtils";
import { openContentTabAtom, openDiffAtom } from "../../../stores/editorStore";
import { getDefaultStore } from "jotai";

export const statusCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const all = context.args.includes("--all");
  const show = getFlag(context, "--show", "-s");
  const store = getDefaultStore();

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

      // For single-file path diffs, open in diff editor
      if (!isCommitHash) {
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

        store.set(openDiffAtom, {
          original,
          modified,
          filePath: show.value,
        });
        return;
      }

      // Commit hash diff — open in a virtual tab
      store.set(openContentTabAtom, {
        id: `status:${show.value}`,
        content: output.trim(),
        language: "diff",
        label: `${show.value.slice(0, 8)}`,
      });
      return;
    } else {
      // --show with no value: show all diffs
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

    store.set(openContentTabAtom, {
      id: "status:show",
      content: output.trim(),
      language: "diff",
      label: "Changes",
    });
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
