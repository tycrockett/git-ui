import type { CommandHandler } from "../../types/commands";
import { aiCommand } from "./commandHandlers/aiCommand";
import { branchCommand } from "./commandHandlers/branchCommand";
import { commitCommand } from "./commandHandlers/commitCommand";
import { bookmarkCommand } from "./commandHandlers/bookmarkCommand";
import {
  pwdCommand,
  cdCommand,
  lsCommand,
} from "./commandHandlers/directoryCommand";
import { settingsCommand } from "./commandHandlers/settingsCommand";
import { portsCommand } from "./commandHandlers/portsCommand";
import { fetch } from "../git/gitRemoteOperations";
import { changeDirectory, createDirectory } from "../../utils/directoryUtils";
import { updateCommand } from "./commandHandlers/updateCommand";
import { statusCommand } from "./commandHandlers/statusCommand";
import { deleteCommand } from "./commandHandlers/deleteCommand";
import { stashCommand } from "./commandHandlers/stashCommand";
import { applyCommand } from "./commandHandlers/applyCommand";
import { helpCommand } from "./commandHandlers/helpCommand";

export const createCommandRegistry = (): Record<string, CommandHandler> => {
  const main: Record<string, CommandHandler> = {
    ai: {
      execute: async (context) => {
        await aiCommand(context);
      },
    },
    settings: {
      execute: async (context) => {
        await settingsCommand(context);
      },
    },
    clear: {
      execute: async (context) => {
        context.setResults({});
      },
    },
    commit: {
      execute: async (context) => {
        await commitCommand(context);
      },
    },
    branch: {
      execute: async (context) => {
        await branchCommand(context);
      },
    },
    update: {
      execute: async (context) => {
        await updateCommand(context);
      },
    },
    status: {
      execute: async (context) => {
        await statusCommand(context);
      },
    },
    delete: {
      execute: async (context) => {
        await deleteCommand(context);
      },
    },
    stash: {
      execute: async (context) => {
        await stashCommand(context);
      },
    },
    apply: {
      execute: async (context) => {
        await applyCommand(context);
      },
    },
    fetch: {
      execute: async (context) => {
        await fetch(context);
        if (context.add) {
          context.add({ type: "message", key: "fetch", message: "Fetched" });
        }
      },
    },
    bm: {
      execute: async (context) => {
        return await bookmarkCommand(context);
      },
    },
    ports: {
      execute: async (context) => {
        await portsCommand(context);
      },
    },
    help: {
      execute: async (context) => {
        await helpCommand(context, main);
      },
    },
  };

  return {
    ...main,
    pwd: {
      execute: async (context) => {
        await pwdCommand(context);
      },
    },
    mkdir: {
      execute: async (context) => {
        await createDirectory(context.directory, context.args);
      },
    },
    cd: {
      execute: async (context) => {
        await cdCommand(context);
      },
    },
    "..": {
      execute: async (context) => {
        const result = await changeDirectory("..", context);
        if (context.add) {
          context.add({ type: "status", key: "directoryList", result });
        }
      },
    },
    ls: {
      execute: async (context) => {
        await lsCommand(context);
      },
    },
  };
};
