import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openFileAtom } from "../../../stores/editorStore";

function sanitizeDirectory(dir: string): string {
  return dir.replace(/[/\\:]/g, "_");
}

export const notesCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const notesDir = await window.store.path("notes");
  await window.file.mkdir(notesDir);

  if (context.args[0] === "clear") {
    const entries = await window.file.readdir(notesDir);
    const notes = entries.filter((e) => !e.isDirectory && e.name.endsWith(".md"));
    for (const e of notes) {
      await window.file.delete(`${notesDir}/${e.name}`);
    }
    if (context.add) {
      context.add({
        type: "git-message",
        key: "notesClear",
        message: `Cleared ${notes.length} note${notes.length === 1 ? "" : "s"}`,
        icon: "terminal",
      });
    }
    return;
  }

  if (context.args.includes("--list")) {
    const entries = await window.file.readdir(notesDir);
    const notes = entries
      .filter((e) => !e.isDirectory && e.name.endsWith(".md"))
      .map((e) => ({
        name: e.name.replace(/\.md$/, "").replace(/_/g, "/"),
        path: `${notesDir}/${e.name}`,
      }));

    if (context.add) {
      context.add({
        type: "output",
        key: "notesList",
        result: notes,
      });
    }
    return;
  }

  const filename = sanitizeDirectory(context.directory) + ".md";
  const notesPath = `${notesDir}/${filename}`;

  const stat = await window.file.stat(notesPath);
  if (!stat.exists) {
    const dirName = context.directory.split("/").pop() || context.directory;
    await window.file.write(notesPath, `# ${dirName}\n\n`);
  }

  const store = getDefaultStore();
  await store.set(openFileAtom, notesPath);

  if (context.add) {
    context.add({
      type: "git-message",
      key: "notesOpen",
      message: `Opened notes`,
      icon: "terminal",
    });
  }
};
