import type { FullCommandContext } from "../../../types/commands";
import type { Tab } from "../../../types/app";
import { regroup } from "../../workspaces/workspaceActions";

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

  if (subcommand === "group") {
    const groups: string[] = context.settings.groups || [];
    const tabs: Tab[] = (context.settings.tabs || []).map(normalize);
    const remove = context.args.includes("--rm");
    const name = remove ? null : context.args.slice(1).join(" ").trim();

    if (!remove && !name) {
      context.add?.({
        type: "error",
        key: "tabGroup",
        message: "Usage: tab group <name> | tab group --rm",
      });
      return null;
    }

    const nextGroups = !name || groups.includes(name) ? groups : [...groups, name];
    const moved = tabs.map((t) => {
      if (t.path !== context.directory) return t;
      if (!name) {
        const { group: _omit, ...rest } = t;
        return rest as Tab;
      }
      return { ...t, group: name };
    });
    context.setSettings({
      ...context.settings,
      groups: nextGroups,
      tabs: regroup(moved, nextGroups),
    });
    // A pinned or untabbed directory has nothing to move (the group is still
    // created) — say so rather than reporting a move that didn't happen.
    const isTab = tabs.some((t) => t.path === context.directory);
    context.add?.({
      type: "message",
      key: "tabGroup",
      message: !isTab
        ? `${context.directory} is not a regular tab`
        : name
          ? `Grouped under ${name}`
          : "Removed from its group",
    });
    return null;
  }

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
