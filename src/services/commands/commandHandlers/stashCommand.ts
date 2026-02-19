import type { FullCommandContext } from "../../../types/commands";
import { stash } from "../../git/gitBranchOperations";
import { exec, getFlags } from "../../git/gitUtils";
import { getDefaultStore } from "jotai";
import { openDiffAtom } from "../../../stores/editorStore";

export const stashCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const flags = getFlags(context);
  const isHard = flags.includes("--hard");
  const subcommand = context.args[0];

  if (isHard) {
    await exec(context, "git", ["reset", "--hard"]);
    await exec(context, "git", ["clean", "-fd"]);
    if (context.add) {
      context.add({
        type: "message",
        key: "stash",
        message: "Reset complete (hard reset + clean)",
      });
    }
  } else if (subcommand === "apply") {
    await exec(context, `git stash apply`, []);
    if (context.add) {
      context.add({
        type: "message",
        key: "stash",
        message: "Applied stash",
      });
    }
  } else if (subcommand === "list") {
    const result = await window.cli.git(["stash", "list"], context.directory);
    if (context.add) {
      context.add({
        type: "message",
        key: "stash-list",
        message: result.stdout.trim() || "No stashes",
      });
    }
  } else if (subcommand === "pop") {
    const index = context.args[1] || "0";
    await window.cli.git(["stash", "pop", `stash@{${index}}`], context.directory);
    if (context.add) {
      context.add({
        type: "message",
        key: "stash-pop",
        message: `Popped stash@{${index}}`,
      });
    }
  } else if (subcommand === "drop") {
    const index = context.args[1] || "0";
    await window.cli.git(["stash", "drop", `stash@{${index}}`], context.directory);
    if (context.add) {
      context.add({
        type: "message",
        key: "stash-drop",
        message: `Dropped stash@{${index}}`,
      });
    }
  } else if (subcommand === "show") {
    const index = context.args[1] || "0";
    const result = await window.cli.git(["stash", "show", "-p", `stash@{${index}}`], context.directory);
    const store = getDefaultStore();
    store.set(openDiffAtom, {
      original: "",
      modified: result.stdout,
      filePath: `stash@{${index}}`,
    });
  } else {
    await stash(context);
    if (context.add) {
      context.add({
        type: "message",
        key: "stash",
        message: "Stashed changes",
      });
    }
  }
};
