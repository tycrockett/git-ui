import type { CommandHandler } from "../../types/commands";
import { aiCommand } from "./commandHandlers/aiCommand";
import { branchCommand } from "./commandHandlers/branchCommand";
import { commitCommand } from "./commandHandlers/commitCommand";
import { bookmarkCommand } from "./commandHandlers/bookmarkCommand";
import { tabCommand } from "./commandHandlers/tabCommand";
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
import { todoCommand } from "./commandHandlers/todoCommand";
import { terminalCommand } from "./commandHandlers/terminalCommand";
import { claudeCommand } from "./commandHandlers/claudeCommand";
import { resetCommand } from "./commandHandlers/resetCommand";
import { editCommand } from "./commandHandlers/editCommand";

export const createCommandRegistry = (): Record<string, CommandHandler> => {
  const main: Record<string, CommandHandler> = {
    ai: {
      type: "built-in",
      execute: async (context) => {
        await aiCommand(context);
      },
    },
    settings: {
      type: "built-in",
      execute: async (context) => {
        await settingsCommand(context);
      },
    },
    clear: {
      type: "built-in",
      execute: async (context) => {
        context.setResults({});
      },
    },
    commit: {
      type: "git",
      execute: async (context) => {
        await commitCommand(context);
      },
    },
    branch: {
      type: "git",
      execute: async (context) => {
        await branchCommand(context);
      },
    },
    update: {
      type: "git",
      execute: async (context) => {
        await updateCommand(context);
      },
    },
    status: {
      type: "git",
      execute: async (context) => {
        await statusCommand(context);
      },
    },
    delete: {
      type: "git",
      execute: async (context) => {
        await deleteCommand(context);
      },
    },
    stash: {
      type: "git",
      execute: async (context) => {
        await stashCommand(context);
      },
    },
    apply: {
      type: "git",
      execute: async (context) => {
        await applyCommand(context);
      },
    },
    reset: {
      type: "git",
      execute: async (context) => {
        await resetCommand(context);
      },
    },
    fetch: {
      type: "git",
      execute: async (context) => {
        await fetch(context);
      },
    },
    bm: {
      type: "built-in",
      execute: async (context) => {
        return await bookmarkCommand(context);
      },
    },
    tab: {
      type: "built-in",
      execute: async (context) => {
        return await tabCommand(context);
      },
    },
    ports: {
      type: "built-in",
      execute: async (context) => {
        await portsCommand(context);
      },
    },
    help: {
      type: "built-in",
      execute: async (context) => {
        await helpCommand(context, main);
      },
    },
    todo: {
      type: "built-in",
      execute: async (context) => {
        await todoCommand(context);
      },
    },
    terminal: {
      type: "built-in",
      execute: async (context) => {
        await terminalCommand(context);
      },
    },
    claude: {
      type: "built-in",
      execute: async (context) => {
        await claudeCommand(context);
      },
    },
    edit: {
      type: "built-in",
      execute: async (context) => {
        await editCommand(context);
      },
    },
    pwd: {
      type: "terminal",
      execute: async (context) => {
        await pwdCommand(context);
      },
    },
    mkdir: {
      type: "terminal",
      execute: async (context) => {
        await createDirectory(context.directory, context.args);
      },
    },
    cd: {
      type: "terminal",
      execute: async (context) => {
        await cdCommand(context);
      },
    },
    "..": {
      type: "terminal",
      execute: async (context) => {
        const result = await changeDirectory("..", context);
        if (context.add) {
          context.add({ type: "status", key: "directoryList", result });
        }
      },
    },
    ls: {
      type: "terminal",
      execute: async (context) => {
        await lsCommand(context);
      },
    },
  };

  return main;
};
