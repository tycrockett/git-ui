import type { FullCommandContext } from "../../../types/commands";
import { stash } from "../../git/gitBranchOperations";
import { exec } from "../../git/gitUtils";
import { getDefaultStore } from "jotai";
import { openDiffAtom } from "../../../stores/editorStore";

const stashIndex = (context: FullCommandContext): string =>
  context.args.find((a) => /^\d+$/.test(a)) || "0";

export const stashCommand = async (
  context: FullCommandContext
): Promise<void> => {
  await stash(context);
  if (context.add) {
    context.add({
      type: "message",
      key: "stash",
      message: "Stashed changes",
    });
  }
};

export const applyCommand = async (
  context: FullCommandContext
): Promise<void> => {
  await exec(context, `git stash apply`, []);
  if (context.add) {
    context.add({
      type: "message",
      key: "stash",
      message: "Applied stash",
    });
  }
};

export const popCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const index = stashIndex(context);
  await window.cli.git(["stash", "pop", `stash@{${index}}`], context.directory);
  if (context.add) {
    context.add({
      type: "message",
      key: "stash-pop",
      message: `Popped stash@{${index}}`,
    });
  }
};

export const showCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const index = stashIndex(context);
  const result = await window.cli.git(["stash", "show", "-p", `stash@{${index}}`], context.directory);
  getDefaultStore().set(openDiffAtom, {
    original: "",
    modified: result.stdout,
    filePath: `stash@{${index}}`,
  });
};

export const dropStash = async (
  context: FullCommandContext
): Promise<void> => {
  const index = stashIndex(context);
  await window.cli.git(["stash", "drop", `stash@{${index}}`], context.directory);
  if (context.add) {
    context.add({
      type: "message",
      key: "stash-drop",
      message: `Dropped stash@{${index}}`,
    });
  }
};

export const listStashes = async (
  context: FullCommandContext
): Promise<void> => {
  const result = await window.cli.git(["stash", "list"], context.directory);
  if (context.add) {
    context.add({
      type: "message",
      key: "stash-list",
      message: result.stdout.trim() || "No stashes",
    });
  }
};

export const resetCommand = async (
  context: FullCommandContext
): Promise<void> => {
  // Destructive and unrecoverable — the flag is the confirmation.
  if (!context.args.includes("--hard")) {
    if (context.add) {
      context.add({
        type: "error",
        key: "reset",
        message: "reset discards all uncommitted work — run 'reset --hard' to confirm",
      });
    }
    return;
  }

  const branch = context.args.find((a) => !a.startsWith("-"));
  let target: string[] = [];
  if (branch) {
    await exec(context, "git", ["fetch", "origin"]);
    const base = await exec(context, "git", ["merge-base", "HEAD", `origin/${branch}`]);
    target = [base.stdout.trim()];
  }
  await exec(context, "git", ["reset", "--hard", ...target]);
  await exec(context, "git", ["clean", "-fd"]);
  if (context.add) {
    context.add({
      type: "message",
      key: "reset",
      message: branch
        ? `Reset to where this branch left origin/${branch} (hard reset + clean)`
        : "Reset complete (hard reset + clean)",
    });
  }
};
