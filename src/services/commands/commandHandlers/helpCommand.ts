import type { FullCommandContext } from "../../../types/commands";
import { helpGroups } from "../helpMetadata";

export const helpCommand = async (
  context: FullCommandContext,
): Promise<void> => {
  if (!context.add) return;

  const [first, second] = context.args;
  const group = first
    ? helpGroups.find((g) => g.label.toLowerCase() === first.toLowerCase())
    : undefined;

  // `help <command>` still resolves without naming its category.
  if (first && !group) {
    context.add({ type: "help", key: first, id: Date.now() });
    return;
  }
  if (group && second) {
    context.add({ type: "help", key: second, id: Date.now() });
    return;
  }

  const custom = Object.keys(context.settings.commands || {}).map(
    (item: string) => ({
      name: item,
      value: context.settings.commands[item],
    })
  );

  context.add({
    type: "output",
    key: "cmds",
    result: {
      groups: group ? [group] : helpGroups,
      custom,
      view: group ? "list" : "categories",
    },
  });
};
