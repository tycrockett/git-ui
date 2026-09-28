import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openBoltAtom } from "../../../stores/editorStore";
import { chatBoltAtom } from "../../../stores/boltCommandStore";

export const boltCommand = async (context: FullCommandContext): Promise<void> => {
  if (context.args.length) return void getDefaultStore().set(chatBoltAtom, { text: context.args.join(" ") });
  getDefaultStore().set(openBoltAtom);
};
