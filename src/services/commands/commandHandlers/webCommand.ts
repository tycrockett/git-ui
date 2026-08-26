import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openWebAtom } from "../../../stores/editorStore";
import { getFlag } from "../../git/gitUtils";
import { toUrl } from "../../../utils";

export const webCommand = async (context: FullCommandContext): Promise<void> => {
  const arg = context.args.find((a) => !a.startsWith("-"));

  if (getFlag(context, "--open", "-o").present) {
    if (arg) await window.browsers.route(toUrl(arg));
    return;
  }

  getDefaultStore().set(openWebAtom, arg ? toUrl(arg) : "");
};
