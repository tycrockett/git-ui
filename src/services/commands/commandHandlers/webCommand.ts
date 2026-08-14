import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openWebAtom } from "../../../stores/editorStore";
import { toUrl } from "../../../utils";

export const webCommand = async (context: FullCommandContext): Promise<void> => {
  const arg = context.args[0];
  getDefaultStore().set(openWebAtom, arg ? toUrl(arg) : "");
};
