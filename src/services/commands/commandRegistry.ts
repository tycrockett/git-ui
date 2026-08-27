import type { CommandHandler } from "../../types/commands";
import {
  newCommand,
  goCommand,
  renameCommand,
  pruneCommand,
  traceCommand,
  openCommand,
  fetchCommand,
} from "./commandHandlers/branchCommand";
import {
  commitCommand,
  undoCommand,
  amendCommand,
} from "./commandHandlers/commitCommand";
import { delCommand } from "./commandHandlers/delCommand";
import { listCommand } from "./commandHandlers/listCommand";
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
import {
  updateCommand,
  mergeCommand,
  pushCommand,
} from "./commandHandlers/updateCommand";
import { statusCommand } from "./commandHandlers/statusCommand";
import {
  stashCommand,
  applyCommand,
  popCommand,
  showCommand,
  resetCommand,
} from "./commandHandlers/stashCommand";
import { helpCommand } from "./commandHandlers/helpCommand";
import { todoCommand } from "./commandHandlers/todoCommand";
import { terminalCommand } from "./commandHandlers/terminalCommand";
import { webCommand } from "./commandHandlers/webCommand";
import { editCommand } from "./commandHandlers/editCommand";
import { debugCommand } from "./commandHandlers/debugCommand";
import { notesCommand } from "./commandHandlers/notesCommand";
import { snippetsCommand } from "./commandHandlers/snippetsCommand";
import { changesCommand } from "./commandHandlers/changesCommand";
import { visualizeCommand } from "./commandHandlers/visualizeCommand";
import { flowCommand } from "./commandHandlers/flowCommand";
import { flowsCommand } from "./commandHandlers/flowsCommand";
import { forgeCommand } from "./commandHandlers/forgeCommand";

// Verbs whose first positional argument is a branch name — drives argument
// tab-completion and match highlighting in the results dropdown.
export const BRANCH_ARG_COMMANDS = new Set(["go", "new", "del", "merge"]);

// Declaration order is the tab-completion tiebreak (useKeyboardShortcuts takes
// the first key that startsWith the input), so the git verbs lead each prefix.
export const createCommandRegistry = (): Record<string, CommandHandler> => {
  const main: Record<string, CommandHandler> = {
    commit: {
      type: "git",
      execute: async (context) => {
        await commitCommand(context);
      },
    },
    new: {
      type: "git",
      execute: async (context) => {
        await newCommand(context);
      },
    },
    go: {
      type: "git",
      execute: async (context) => {
        await goCommand(context);
      },
    },
    list: {
      type: "git",
      execute: async (context) => {
        await listCommand(context);
      },
    },
    del: {
      type: "git",
      execute: async (context) => {
        await delCommand(context);
      },
    },
    push: {
      type: "git",
      execute: async (context) => {
        await pushCommand(context);
      },
    },
    pop: {
      type: "git",
      execute: async (context) => {
        await popCommand(context);
      },
    },
    prune: {
      type: "git",
      execute: async (context) => {
        await pruneCommand(context);
      },
    },
    merge: {
      type: "git",
      execute: async (context) => {
        await mergeCommand(context);
      },
    },
    fetch: {
      type: "git",
      execute: async (context) => {
        await fetchCommand(context);
      },
    },
    apply: {
      type: "git",
      execute: async (context) => {
        await applyCommand(context);
      },
    },
    amend: {
      type: "git",
      execute: async (context) => {
        await amendCommand(context);
      },
    },
    rename: {
      type: "git",
      execute: async (context) => {
        await renameCommand(context);
      },
    },
    reset: {
      type: "git",
      execute: async (context) => {
        await resetCommand(context);
      },
    },
    undo: {
      type: "git",
      execute: async (context) => {
        await undoCommand(context);
      },
    },
    open: {
      type: "git",
      execute: async (context) => {
        await openCommand(context);
      },
    },
    status: {
      type: "git",
      execute: async (context) => {
        await statusCommand(context);
      },
    },
    show: {
      type: "git",
      execute: async (context) => {
        await showCommand(context);
      },
    },
    stash: {
      type: "git",
      execute: async (context) => {
        await stashCommand(context);
      },
    },
    sync: {
      type: "git",
      execute: async (context) => {
        await updateCommand(context);
      },
    },
    changes: {
      type: "built-in",
      execute: async (context) => {
        await changesCommand(context);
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
    // The close itself is App.tsx's `nonResultCommands`; the entry exists so the
    // word parses as a command instead of erroring.
    close: {
      type: "built-in",
      execute: async () => {},
    },
    exit: {
      type: "built-in",
      execute: async () => {
        window.lifecycle.quit();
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
    web: {
      type: "built-in",
      execute: async (context) => {
        await webCommand(context);
      },
    },
    // Below `tab`/`todo`/`terminal` on purpose — they own the `t` prefix.
    trace: {
      type: "git",
      execute: async (context) => {
        await traceCommand(context);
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
    visualize: {
      type: "built-in",
      execute: async (context) => {
        await visualizeCommand(context);
      },
    },
    flow: {
      type: "built-in",
      execute: async (context) => {
        await flowCommand(context);
      },
    },
    flows: {
      type: "built-in",
      execute: async (context) => {
        await flowsCommand(context);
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
