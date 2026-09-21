import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openAgentsAtom } from "../../../stores/editorStore";

export const agentsCommand = async (_context: FullCommandContext): Promise<void> => {
  getDefaultStore().set(openAgentsAtom);
};
