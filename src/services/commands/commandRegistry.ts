import type { CommandHandler } from "../../types/commands";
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
import { changeDirectory, createDirectory } from "../../utils/directoryUtils";
import { updateCommand } from "./commandHandlers/updateCommand";
import { statusCommand } from "./commandHandlers/statusCommand";
import { stashCommand } from "./commandHandlers/stashCommand";
import { helpCommand } from "./commandHandlers/helpCommand";
import { todoCommand } from "./commandHandlers/todoCommand";
import { terminalCommand } from "./commandHandlers/terminalCommand";
import { editCommand } from "./commandHandlers/editCommand";
import { debugCommand } from "./commandHandlers/debugCommand";
import { notesCommand } from "./commandHandlers/notesCommand";
import { snippetsCommand } from "./commandHandlers/snippetsCommand";
import { changesCommand } from "./commandHandlers/changesCommand";
import { visualizeCommand } from "./commandHandlers/visualizeCommand";
import { callgraphCommand } from "./commandHandlers/callgraphCommand";
import { forgeCommand } from "./commandHandlers/forgeCommand";

export const createCommandRegistry = (): Record<string, CommandHandler> => {
  const main: Record<string, CommandHandler> = {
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
    exit: {
      type: "built-in",
      execute: async () => {
        window.lifecycle.quit();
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
    sync: {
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
    stash: {
      type: "git",
      execute: async (context) => {
        await stashCommand(context);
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
        await helpCommand(context);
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
edit: {
      type: "built-in",
      execute: async (context) => {
        await editCommand(context);
      },
    },
    debug: {
      type: "built-in",
      execute: async (context) => {
        await debugCommand(context);
      },
    },
    notes: {
      type: "built-in",
      execute: async (context) => {
        await notesCommand(context);
      },
    },
    snippets: {
      type: "built-in",
      execute: async (context) => {
        await snippetsCommand(context);
      },
    },
    changes: {
      type: "built-in",
      execute: async (context) => {
        await changesCommand(context);
      },
    },
    visualize: {
      type: "built-in",
      execute: async (context) => {
        await visualizeCommand(context);
      },
    },
    callgraph: {
      type: "built-in",
      execute: async (context) => {
        await callgraphCommand(context);
      },
    },
    forge: {
      type: "built-in",
      execute: async (context) => {
        await forgeCommand(context);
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
