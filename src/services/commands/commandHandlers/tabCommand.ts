import type { FullCommandContext } from "../../../types/commands";
import type { Tab } from "../../../types/app";
import { regroup } from "../../workspaces/workspaceActions";
import { tabNameFor } from "../../../stores/directoryStore";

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
    const flagAt = context.args.indexOf("--name");

    if (flagAt !== -1) {
      const newName = context.args.slice(flagAt + 1).join(" ").trim();
      const tabs: Tab[] = (context.settings.tabs || []).map(normalize);
      const old = tabs.find((t) => t.path === context.directory)?.group;

      if (!newName) {
        context.add?.({ type: "error", key: "tabGroup", message: "Usage: tab group --name <new-name>" });
        return null;
      }
      if (!old) {
        context.add?.({ type: "error", key: "tabGroup", message: "Current tab has no group" });
        return null;
      }
      if (groups.includes(newName)) {
        context.add?.({ type: "error", key: "tabGroup", message: `Group ${newName} already exists` });
        return null;
      }

      context.setSettings({
        ...context.settings,
        groups: groups.map((g) => (g === old ? newName : g)),
        tabs: tabs.map((t) => (t.group === old ? { ...t, group: newName } : t)),
      });
      context.add?.({ type: "message", key: "tabGroup", message: `Renamed group ${old} to ${newName}` });
      return null;
    }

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
  const newName = getFlag(context.args, "--name");
  const name = newName || tabNameFor(context.directory);
  const tabs = (context.settings.tabs || []).map(normalize);
  const pinned = (context.settings.pinned || []).map(normalize);

  const pathFlag = getFlag(context.args, "--path");
  const target = pathFlag || context.directory;
  const known = [...tabs, ...pinned].some((t) => t.path === target);

  if (pathFlag && (!known || !newName)) {
    const message = known ? "Usage: tab --name <name> --path <tab path>" : `No tab at ${pathFlag}`;
    context.add?.({ type: "error", key: "tabRename", message });
    return null;
  }

  if (newName && known) {
    const rename = (t: Tab): Tab => (t.path === target ? { ...t, name } : t);
    context.setSettings({ ...context.settings, tabs: tabs.map(rename), pinned: pinned.map(rename) });
    context.add?.({ type: "message", key: "tabRename", message: `Renamed tab to ${name}` });
    return null;
  }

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
