import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openFileAtom } from "../../../stores/editorStore";
import { loadSnippetsAtom } from "../../snippets/snippetStore";

export const snippetsCommand = async (
  context: FullCommandContext
): Promise<void> => {
  const store = getDefaultStore();

  // Get path to snippets.json in userData
  const snippetsPath = await window.store.path("snippets.json");

  // Create file if it doesn't exist
  const stat = await window.file.stat(snippetsPath);
  if (!stat.exists) {
    const defaultSnippets = {
      "Example Snippet": {
        prefix: "example",
        body: ["console.log('$1');", "$0"],
        description: "An example snippet",
        scope: "typescript,javascript",
      },
    };
    await window.file.write(snippetsPath, JSON.stringify(defaultSnippets, null, 2));
  }

  // Open in editor
  await store.set(openFileAtom, snippetsPath);

  // Reload snippets
  await store.set(loadSnippetsAtom);

  if (context.add) {
    context.add({
      type: "message",
      key: "snippets",
      message: "Opened snippets.json — edit and save to update snippets",
    });
  }
};
