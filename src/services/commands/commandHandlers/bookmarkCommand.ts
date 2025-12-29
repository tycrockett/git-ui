import type { FullCommandContext } from "../../../types/commands";

export const bookmarkCommand = async (
  context: FullCommandContext
): Promise<void | null> => {
  const command = context.args[0];
  if (command === "x") {
    const tabs = context.settings.tabs.filter(
      (item: string) => item !== context.directory
    );
    context.setSettings({ ...context.settings, tabs });
    if (context.add) {
      context.add({
        type: "message",
        key: "bookmarkX",
        message: `Removed ${context.directory} from tabs`,
      });
    }
    return null;
  } else if (command === "tab") {
    const tabs = context.settings.tabs || [];
    tabs.push(context.directory);
    context.setSettings({
      ...context.settings,
      tabs,
    });
    if (context.add) {
      context.add({
        type: "message",
        key: "bookmarkTab",
        message: `Added ${context.directory} to tabs`,
      });
    }
    return null;
  } else if (command === "add") {
    if (!context.args[1]) {
      throw new Error("No bookmark name provided");
    }
    context.setSettings({
      ...context.settings,
      bookmarks: {
        ...(context.settings.bookmarks || {}),
        [context.args[1]]: context.directory,
      },
    });
    if (context.add) {
      context.add({
        type: "message",
        key: "bookmarkAdd",
        message: `Bookmark ${context.args[1]} set to ${context.directory}`,
      });
    }
  } else if (command === "go") {
    const directory = context.settings.bookmarks?.[context.args[1]];
    if (!directory) {
      throw new Error("Bookmark not found");
    }
    context.setDirectory(directory);
    if (context.add) {
      context.add({
        type: "message",
        key: "bookmarkGo",
        message: `Switched to bookmark ${context.args[1]}`,
      });
    }
  } else if (command === "list") {
    if (context.add) {
      context.add({
        type: "output",
        key: "bookmarkList",
        result: Object.keys(context.settings.bookmarks || {}).map((key) => ({
          key,
          value: context.settings.bookmarks[key],
        })),
      });
    }
  } else if (command === "rm") {
    if (!context.args[1]) {
      throw new Error("No bookmark name provided");
    }
    const bookmarks = { ...context.settings.bookmarks };
    delete bookmarks[context.args[1]];
    context.setSettings({ ...context.settings, bookmarks });
    if (context.add) {
      context.add({
        type: "message",
        key: "bookmarkRemove",
        message: `Removed bookmark ${context.args[1]}`,
      });
    }
  } else {
    throw new Error("Invalid command");
  }
};
