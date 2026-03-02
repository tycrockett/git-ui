import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openFileAtom } from "../../../stores/editorStore";
import { mruListAtom } from "../../../stores/mruStore";
import { groupFileSearchResults } from "../../../services/fileSearch";

export const editCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const filePath = context.args[0];
  if (!filePath) {
    if (context.add) {
      context.add({
        type: "error",
        key: "editError",
        message: "Usage: edit <file>",
      });
    }
    return;
  }

  // Resolve relative paths against current directory
  const absolutePath = filePath.startsWith("/")
    ? filePath
    : `${context.directory}/${filePath}`;

  const stat = await window.file.stat(absolutePath);
  if (stat.exists && stat.isFile) {
    const store = getDefaultStore();
    await store.set(openFileAtom, absolutePath);

    if (context.add) {
      context.add({
        type: "git-message",
        key: "editOpen",
        message: `Opened ${filePath}`,
        icon: "terminal",
      });
    }
    return;
  }

  // Search for files matching the query — try git ls-files first, fall back to find
  const query = filePath.toLowerCase();
  let matches: string[] = [];

  try {
    const result = await window.cli.git(
      ["ls-files", "--cached", "--others", "--exclude-standard"],
      context.directory
    );
    const allFiles = (result.stdout || "")
      .split("\n")
      .map((l: string) => l.trim())
      .filter(Boolean);
    matches = allFiles.filter((f: string) => f.toLowerCase().includes(query));
  } catch {
    // Not a git repo or git failed — fall back to find with properly quoted pattern
    try {
      const result = await window.cli.run(
        "find",
        [
          ".",
          "-type", "f",
          "-iname", `'*${filePath}*'`,
          "-not", "-path", "'*/node_modules/*'",
          "-not", "-path", "'*/.git/*'",
          "-not", "-path", "'*/dist/*'",
        ],
        context.directory
      );
      matches = (result.stdout || "")
        .split("\n")
        .map((l: string) => l.trim().replace(/^\.\//, ""))
        .filter(Boolean);
    } catch {
      // find also failed
    }
  }

  // If exactly one match, open it directly
  if (matches.length === 1) {
    const store = getDefaultStore();
    const matchPath = matches[0].startsWith("/")
      ? matches[0]
      : `${context.directory}/${matches[0]}`;
    await store.set(openFileAtom, matchPath);
    if (context.add) {
      context.add({
        type: "git-message",
        key: "editOpen",
        message: `Opened ${matches[0]}`,
        icon: "terminal",
      });
    }
    return;
  }

  if (context.add) {
    if (matches.length === 0) {
      context.add({
        type: "error",
        key: "editError",
        message: `No files matching "${filePath}"`,
      });
    } else {
      const store = getDefaultStore();
      const mruList = store.get(mruListAtom);
      const groups = groupFileSearchResults(query, matches, mruList, context.directory);
      context.add({
        type: "output",
        key: "fileSearch",
        message: `Files matching "${filePath}"`,
        result: groups,
        directory: context.directory,
      });
    }
  }
};
