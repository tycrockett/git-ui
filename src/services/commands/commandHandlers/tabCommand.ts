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
    const name = context.args.slice(1).join(" ").trim();

    if (!name) {
      context.add?.({
        type: "error",
        key: "tabGroup",
        message: "Usage: tab group <name>",
      });
      return null;
    }
    if (groups.includes(name)) {
      context.add?.({
        type: "message",
        key: "tabGroup",
        message: `Group ${name} already exists`,
      });
      return null;
    }

    context.setSettings({ ...context.settings, groups: [...groups, name] });
    context.add?.({
      type: "message",
      key: "tabGroup",
      message: `Created group ${name}`,
    });
    return null;
  }

  if (subcommand === "add" || subcommand === "ungroup") {
    const groups: string[] = context.settings.groups || [];
    const tabs: Tab[] = (context.settings.tabs || []).map(normalize);
    const remove = subcommand === "ungroup";
    const name = remove ? null : context.args.slice(1).join(" ").trim();

    if (!remove && !name) {
      context.add?.({
        type: "error",
        key: "tabGroup",
        message: "Usage: tab add <group-name> | tab ungroup",
      });
      return null;
    }
    if (name && !groups.includes(name)) {
      context.add?.({
        type: "error",
        key: "tabGroup",
        message: `No group named ${name} — tab group ${name} creates it`,
      });
      return null;
    }
    if (!tabs.some((t) => t.path === context.directory)) {
      context.add?.({
        type: "error",
        key: "tabGroup",
        message: `${context.directory} is not a regular tab`,
      });
      return null;
    }

    const moved = tabs.map((t) => {
      if (t.path !== context.directory) return t;
      if (!name) {
        const { group: _omit, ...rest } = t;
        return rest as Tab;
      }
      return { ...t, group: name };
    });
    context.setSettings({ ...context.settings, tabs: regroup(moved, groups) });
    context.add?.({
      type: "message",
      key: "tabGroup",
      message: name ? `Grouped under ${name}` : "Removed from its group",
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
