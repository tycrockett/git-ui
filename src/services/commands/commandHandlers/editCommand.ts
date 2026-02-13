import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openFileAtom } from "../../../stores/editorStore";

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

  // Search for files matching the query
  try {
    const result = await window.cli.run(
      "find",
      [".", "-type", "f", "-iname", `*${filePath}*`, "-not", "-path", "*/node_modules/*", "-not", "-path", "*/.git/*", "-not", "-path", "*/dist/*"],
      context.directory
    );
    const matches = (result.stdout || "")
      .split("\n")
      .map((l: string) => l.trim().replace(/^\.\//, ""))
      .filter(Boolean);

    if (context.add) {
      context.add({
        type: "output",
        key: "fileSearch",
        message: `Files matching "${filePath}"`,
        result: matches,
        directory: context.directory,
      });
    }
  } catch {
    if (context.add) {
      context.add({
        type: "error",
        key: "editError",
        message: `File not found: ${filePath}`,
      });
    }
  }
};
