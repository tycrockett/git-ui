import type { CommandContext } from "./gitUtils";
import { exec, getFlags, getFlag } from "./gitUtils";
import { getCurrentBranch } from "./gitOperations";
import { getLogs, getDefaultBranch } from "./gitRepositoryOperations";
import { gitStatus } from "./gitOperations";
import { hasRemoteBranch } from "./gitRemoteOperations";
import { push } from "./gitRemoteOperations";
import {
  COMMIT_SYSTEM_PROMPT,
  COMMIT_SYSTEM_PROMPT_FILES,
  commitFilesUserMessage,
  commitMessageUserMessage,
} from "../ai/prompts";

/**
 * Commits with `message` via a file, so backticks/$() in the message are never
 * shell-expanded — exec() runs commands through `spawn(..., { shell: true })`.
 */
const commitWithMessage = async (
  context: CommandContext,
  message: string,
  extraFlags: string[] = []
): Promise<void> => {
  const gitDir = (
    await exec(context, `git rev-parse --absolute-git-dir`, [])
  ).stdout.trim();
  const msgPath = `${gitDir}/GROVE_COMMITMSG`;
  await window.file.write(msgPath, message);
  try {
    await exec(
      context,
      `git commit ${extraFlags.map((f) => `${f} `).join("")}-F "${msgPath}"`,
      []
    );
  } finally {
    await window.file.delete(msgPath).catch(() => {});
  }
};

/**
 * Generates an AI commit message based on staged changes
 */
export const aiCommitMessage = async (
  context: CommandContext
): Promise<string> => {
  const directory = context.directory;
  const PER_FILE_LINE_CAP = 300;
  const TOTAL_LINE_CAP = 1800;

  await window.cli.run(`git add .`, [], directory);

  // --- Pass 1: staged files + metadata ---
  const statusResult = await window.cli.run(
    `git diff --staged --name-status`,
    [],
    directory
  );

  const statusLines = statusResult.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (statusLines.length === 0 && context.setCmd) {
    context.setCmd("");
    return "";
  }

  const filesWithMeta: string[] = [];
  const files: string[] = [];

  for (const line of statusLines) {
    const parts = line.split(/\s+/);
    const rawStatus = parts[0];
    const status = rawStatus.replace(/\d+/, "");
    const file = rawStatus.startsWith("R") ? parts[2] : parts[1];
    files.push(file);
    if (!file) continue;

    if (status === "D") {
      filesWithMeta.push(`- ${file} (D)`);
      continue;
    }

    const lineCountResult = await window.cli.run(
      `git show :${file} | wc -l`,
      [],
      directory
    );

    const lineCount = Number(lineCountResult.stdout.trim()) || 0;

    filesWithMeta.push(
      `- ${file} (${status}, ${lineCount.toLocaleString()} lines)`
    );
  }

  // --- Ask AI which files matter ---
  const filesReply = await window.ai.complete({
    system: COMMIT_SYSTEM_PROMPT_FILES,
    user: commitFilesUserMessage(filesWithMeta),
    temperature: 0,
  });

  // The model returns a JSON array as text; a bad reply must not abort the commit.
  let aiSelected: string[];
  try {
    const stripped = filesReply.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
    const parsed = JSON.parse(stripped);
    aiSelected = Array.isArray(parsed) ? parsed : files;
  } catch {
    aiSelected = files;
  }
  const safeFiles = aiSelected.filter((file) => files.includes(file));

  // --- Pass 2: build diff payload ---
  let totalLines = 0;
  const payloadParts: string[] = [
    "Staged files:",
    ...filesWithMeta,
    "",
    "Diffs:",
  ];

  for (const file of safeFiles) {
    if (totalLines >= TOTAL_LINE_CAP) {
      payloadParts.push(`--- ${file} ---`);
      payloadParts.push(`(diff omitted: total line budget exceeded)`);
      continue;
    }

    const safeFile = file.replace(/"/g, '\\"');

    const diffResult = await window.cli.run(
      `git diff --staged -- "${safeFile}"`,
      [],
      directory
    );

    const diffText = diffResult.stdout;
    const diffLines = diffText.split("\n");

    payloadParts.push(`--- ${file} ---`);

    if (!diffText.trim()) {
      payloadParts.push(`(no textual diff)`);
      continue;
    }

    const remainingBudget = TOTAL_LINE_CAP - totalLines;
    const fileCap = Math.min(PER_FILE_LINE_CAP, remainingBudget);

    if (diffLines.length > fileCap) {
      payloadParts.push(
        ...diffLines.slice(0, fileCap),
        `… diff truncated (${diffLines.length} lines total)`
      );
      totalLines += fileCap;
    } else {
      payloadParts.push(...diffLines);
      totalLines += diffLines.length;
    }
  }

  // --- Final commit message generation ---
  const message = await window.ai.complete({
    system: COMMIT_SYSTEM_PROMPT,
    user: commitMessageUserMessage(payloadParts.join("\n")),
  });

  const firstLine = message.trim().split("\n").find((l) => l.trim()) || "";
  return firstLine.trim().replace(/^["'`]+|["'`]+$/g, "");
};

/**
 * Commits changes with optional message and push
 */
export const commit = async (context: CommandContext): Promise<void> => {
  // Handle --undo flag (reset HEAD~ or checkout file from default branch)
  const undo = getFlag(context, "--undo");
  if (undo.present) {
    if (undo.value !== undefined) {
      const value = undo.value.trim();
      if (!value) {
        throw new Error("commit --undo= requires a commit hash or file path");
      }

      // --undo=commit-hash: drop that specific commit from history
      let isValidCommit = false;
      try {
        const revParseResult = await exec(
          context,
          `git rev-parse --verify ${value}^{commit}`,
          []
        );
        isValidCommit = true;
        const targetHash = revParseResult.stdout.trim();

        try {
          await exec(
            context,
            `git rebase --onto ${targetHash}~ ${targetHash}`,
            []
          );
        } catch {
          // Rebase paused on conflict
          if (context.add) {
            context.add({
              type: "git-message",
              key: "commitPop",
              message: `Conflict while dropping ${targetHash.substring(0, 7)} — resolve conflicts then run 'git rebase --continue'`,
              icon: "warning",
            });
          }
          return;
        }

        if (context.add) {
          context.add({
            type: "git-message",
            key: "commitPop",
            message: `Dropped commit ${targetHash.substring(0, 7)} from history`,
            icon: "undo",
          });
        }
        return;
      } catch {
        if (isValidCommit) throw new Error("Failed to drop commit");
        // Not a valid commit, fall through to file path handling
      }

      // --undo=filepath: checkout file from default branch
      const filepath = value;
      const defaultBranch = await getDefaultBranch(context.directory);
      try {
        await exec(context, `git checkout ${defaultBranch} -- ${filepath}`, []);
        if (context.add) {
          context.add({
            type: "git-message",
            key: "commitPop",
            message: `Checked out ${filepath} from ${defaultBranch}`,
            icon: "undo",
          });
        }
      } catch (error) {
        // If file doesn't exist on default branch, remove it instead
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        const fileNotFound =
          errorMessage.includes("did not match") ||
          errorMessage.includes("pathspec") ||
          errorMessage.includes("not found");

        if (fileNotFound) {
          try {
            // Try to remove the file (handles tracked files)
            await exec(context, `git rm -f ${filepath}`, []);
          } catch (rmError) {
            // If file is staged, unstage it first then remove
            const rmErrorMessage =
              rmError instanceof Error ? rmError.message : String(rmError);
            if (
              rmErrorMessage.includes("staged") ||
              rmErrorMessage.includes("index") ||
              rmErrorMessage.includes("not staged")
            ) {
              await exec(context, `git reset HEAD -- ${filepath}`, []);
              await exec(context, `git rm -f ${filepath}`, []);
            } else if (rmErrorMessage.includes("not in the index")) {
              // File is untracked, use regular rm
              await exec(context, `rm ${filepath}`, []);
            } else {
              // Re-throw if it's a different error
              throw rmError;
            }
          }
          if (context.add) {
            context.add({
              type: "git-message",
              key: "commitPop",
              message: `Removed ${filepath} (file didn't exist on ${defaultBranch})`,
              icon: "undo",
            });
          }
        } else {
          // Re-throw if it's a different error
          throw error;
        }
      }
    } else {
      // --undo: reset HEAD~ (exact same behavior as before)
      const currentHashResult = await exec(context, `git rev-parse HEAD`, []);
      const currentHash = currentHashResult.stdout.trim();

      await exec(context, `git reset HEAD~`, []);

      const newHashResult = await exec(context, `git rev-parse HEAD`, []);
      const newHash = newHashResult.stdout.trim();

      if (context.add) {
        context.add({
          type: "git-message",
          key: "commitPop",
          message: `Reset HEAD~ (${currentHash.substring(0, 7)} -> ${newHash.substring(0, 7)})`,
          icon: "undo",
        });
      }
    }
    return;
  }

  // Handle --list flag (show commit logs)
  const list = getFlag(context, "--list", "-l");
  if (list.present) {
    const flags = context.args.filter(
      (item: string) => !item.startsWith("--list") && !item.startsWith("-l")
    );
    if (list.value && /^\d+$/.test(list.value)) {
      const result = await getLogs(context.directory, [...flags, `-${list.value}`]);
      if (context.add) {
        context.add({ type: "status", key: "commitLogs", result });
      }
      return;
    } else {
      const result = await getLogs(context.directory, flags);
      if (context.add) {
        context.add({ type: "status", key: "commitLogs", result });
      }
      return;
    }
  }

  // Handle --ai flag (generate AI commit message and auto-commit)
  const aiFlag = getFlag(context, "--ai");
  if (aiFlag.present) {
    if (context.add) {
      context.add({
        type: "message",
        key: "aiCommitMessage",
        message: "AI is generating a commit message...",
      });
    }
    let aiMessage: string;
    try {
      aiMessage = await aiCommitMessage(context);
    } catch (error) {
      if (context.add) {
        // Same key replaces the "generating" message instead of stranding it.
        context.add({
          type: "error",
          key: "aiCommitMessage",
          message: `AI commit message failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        });
      }
      return;
    }
    if (!aiMessage) {
      if (context.add) {
        context.add({
          type: "message",
          key: "aiCommitMessage",
          message: "No changes to commit",
        });
      }
      return;
    }
    await commitWithMessage(context, aiMessage);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "aiCommitMessage",
        message: `Message: ${aiMessage}`,
        icon: "commit",
      });
    }
    const currentBranch = await getCurrentBranch(context.directory);
    const hasRemote = await hasRemoteBranch(currentBranch, context.directory);
    if (hasRemote) {
      await push(context);
    }
    if (context.add) {
      context.add({
        type: "status",
        key: "gitStatus",
        result: await gitStatus(context),
        hide: true,
      });
    }
    return;
  }

  // Handle --amend flag (rewrite commit message)
  const amend = getFlag(context, "--amend");
  if (amend.present) {
    const hash = getFlag(context, "--hash");
    const newMessage = amend.value;

    if (!newMessage) {
      throw new Error("commit --amend requires a message");
    }

    const escapedMessage = newMessage.replace(/"/g, '\\"');

    if (hash.present && hash.value) {
      // Reword a specific commit via rebase
      const targetHash = hash.value.trim();
      await exec(
        context,
        `GIT_SEQUENCE_EDITOR="sed -i '' 's/^pick ${targetHash}/reword ${targetHash}/'" GIT_EDITOR="printf '${escapedMessage.replace(/'/g, "'\\''")}' >" git rebase -i ${targetHash}~1`,
        []
      );
      if (context.add) {
        context.add({
          type: "git-message",
          key: "commitAmend",
          message: `Rewrote message for ${targetHash.substring(0, 7)}: ${newMessage}`,
          icon: "commit",
        });
      }
    } else {
      // Amend the last commit's message
      await commitWithMessage(context, newMessage, ["--amend"]);
      if (context.add) {
        context.add({
          type: "git-message",
          key: "commitAmend",
          message: `Amended last commit: ${newMessage}`,
          icon: "commit",
        });
      }
    }

    if (context.add) {
      context.add({
        type: "status",
        key: "gitStatus",
        result: await gitStatus(context),
        hide: true,
      });
    }
    return;
  }

  const pushFlag =
    context.args.includes("--push") || context.args.includes("-p");
  const forceFlag =
    context.args.includes("--force") || context.args.includes("-f");

  const flags = getFlags(context, ["--push", "-p", "--ai", "--amend", "--hash", "--force", "-f"]);

  if (flags.length > 0) {
    throw new Error("Invalid flags provided");
  }

  const nonFlagArgs = context.args.filter(
    (item: string) => !item.startsWith("--") && !item.startsWith("-")
  );

  const currentBranch = await getCurrentBranch(context.directory);

  // Support both: 'commit "message"' and 'commit . "message"'
  let addPath = ".";
  let message: string | undefined;

  if (nonFlagArgs.length >= 2) {
    // Two args: first is path, second is message
    addPath = nonFlagArgs[0];
    message = nonFlagArgs[1];
  } else if (nonFlagArgs.length === 1) {
    // One arg: it's the message, path defaults to "."
    message = nonFlagArgs[0];
  }

  if (message) {
    await exec(context, `git add ${addPath}`, []);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "gitMessage",
        message: `Added ${addPath}`,
        icon: "add",
      });
    }
    await commitWithMessage(context, message);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "commitMessage",
        message: `Message: ${message}`,
        icon: "commit",
      });
    }
  }
  const hasRemote = await hasRemoteBranch(currentBranch, context.directory);
  if (pushFlag || hasRemote) {
    await push(context, forceFlag);
  }

  if (context.add) {
    context.add({
      type: "status",
      key: "gitStatus",
      result: await gitStatus(context),
      hide: true,
    });
  }
};
