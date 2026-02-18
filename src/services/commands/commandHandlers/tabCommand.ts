import type { FullCommandContext } from "../../../types/commands";
import type { Tab } from "../../../types/app";

const getFlag = (args: string[], flag: string): string | undefined => {
  const index = args.indexOf(flag);
  if (index === -1 || index + 1 >= args.length) return undefined;
  return args[index + 1];
};

const normalize = (t: any): Tab =>
  typeof t === "string" ? { name: t.split("/").pop() || t, path: t } : t;

export const tabCommand = async (
  context: FullCommandContext
): Promise<void | null> => {
  const subcommand = context.args[0];

  if (subcommand === "rm") {
    const tabs = (context.settings.tabs || []).map(normalize).filter(
      (item) => item.path !== context.directory
    );
    context.setSettings({ ...context.settings, tabs });
    if (context.add) {
      context.add({
        type: "message",
        key: "tabRm",
        message: `Removed ${context.directory} from tabs`,
      });
    }
    return null;
  }

  // Default: add current directory as a tab
  const name = getFlag(context.args, "--name") || context.directory.split("/").pop() || context.directory;
  const tabs = (context.settings.tabs || []).map(normalize);

  // Don't add duplicate paths
  if (tabs.some((t) => t.path === context.directory)) {
    if (context.add) {
      context.add({
        type: "message",
        key: "tabExists",
        message: `${context.directory} is already in tabs`,
      });
    }
    return null;
  }

  tabs.push({ name, path: context.directory });
  context.setSettings({ ...context.settings, tabs });
  if (context.add) {
    context.add({
      type: "message",
      key: "tabAdd",
      message: `Added ${name} to tabs`,
    });
  }
  return null;
};
