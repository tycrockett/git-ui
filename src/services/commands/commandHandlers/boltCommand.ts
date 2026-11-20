import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { chatBoltAtom } from "../../../stores/boltCommandStore";

export const boltCommand = async (context: FullCommandContext): Promise<void> => {
  if (!context.args.length) throw new Error("usage: bolt <request>");
  void getDefaultStore().set(chatBoltAtom, context.args.join(" "));
};
