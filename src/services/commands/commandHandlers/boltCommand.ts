import type { FullCommandContext } from "../../../types/commands";
import { getDefaultStore } from "jotai";
import { openBoltAtom } from "../../../stores/editorStore";

export const boltCommand = async (_context: FullCommandContext): Promise<void> => {
  getDefaultStore().set(openBoltAtom);
};
