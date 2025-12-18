import React, { useEffect, useRef, useState } from "react";
import {
  directoryAtom,
  loadSettingsAtom,
  settingsAtom,
} from "./stores/directoryStore";
import { useAtom } from "jotai";
import { StatusView } from "./components/StatusView";
import { CloudCheckIcon, CloudSlashIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import { Results } from "./components/SwitchResults";
import axios from "axios";
import { useDirectoryWatch } from "./common/useDirectoryWatch";
// const [directory, setDirectory] = useAtom(directoryAtom);
// const [hasDirectory] = useAtom(hasDirectoryAtom);

const isInGit = async (directory: string) => {
  try {
    const parse = await window.cli.run(
      `git rev-parse --is-inside-work-tree`,
      [],
      directory
    );
    return parse.stdout.trim() === "true";
  } catch {
    return false;
  }
};

const getLogs = async (directory: string, args: string[]) => {
  const result = await window.cli.run(
    "git log --oneline --name-only --no-merges -5 " + args.join(" "),
    [],
    directory
  );
  try {
    const split = result.stdout.split("\n");
    let key = "";
    return split.reduce((prev, item) => {
      if (item.includes(" ")) {
        key = item;
      }
      if (key !== item) {
        return { ...prev, [key]: [...(prev[key] || []), item] };
      }
      return prev;
    }, {});
  } catch (err) {
    console.log(err);
    return [];
  }
};

const hasRemoteBranch = async (currentBranch = "", directory: string) => {
  try {
    await window.cli.run(
      `git show-branch remotes/origin/${currentBranch}`,
      [],
      directory
    );
    return true;
  } catch (err) {
    return false;
  }
};

const getBranches = async (directory: string) => {
  const result = await window.cli.run("git branch", [], directory);

  const branchLines = result.stdout
    .split("\n")
    .filter((line: string) => line.trim());

  const branches = await Promise.all(
    branchLines.map(async (item: string) => {
      const name = item.replace(/^\*\s*/, "").trim();
      const hasRemote = await hasRemoteBranch(name, directory);
      return { hasRemote, name };
    })
  );
  const current = await getCurrentBranch(directory);
  return { list: branches, current };
};

type GitResult = { stdout: string; stderr?: string; code?: number };

const git = (args: string[], cwd: string) =>
  window.cli.git(args, cwd) as Promise<GitResult>;

const getDefaultBranch = async (cwd: string) => {
  const clean = (s: string) => s.trim();

  // 1) Most reliable without depending on local origin/HEAD state:
  // "git remote show origin" usually contains: "HEAD branch: main"
  try {
    const r = await git(["remote", "show", "origin"], cwd);
    const m = r.stdout.match(/HEAD branch:\s+(.+)\s*$/m);
    const branch = m?.[1] ? clean(m[1]) : "";
    if (branch) return branch; // <-- returns "main"
  } catch {}

  // 2) If origin/HEAD is a proper symref locally
  try {
    const r = await git(
      ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"],
      cwd
    );
    const ref = clean(r.stdout); // "origin/main"
    if (ref.startsWith("origin/")) return ref.slice("origin/".length);
  } catch {}

  // 3) If rev-parse returns "origin/main" (but ignore "origin/HEAD" / "HEAD")
  try {
    const r = await git(["rev-parse", "--abbrev-ref", "origin/HEAD"], cwd);
    const ref = clean(r.stdout); // "origin/main" OR "origin/HEAD"
    if (ref.startsWith("origin/") && ref !== "origin/HEAD")
      return ref.slice("origin/".length);
  } catch {}

  // 4) Ask the remote directly (requires network access; ignore if blocked)
  try {
    const r = await git(["ls-remote", "--symref", "origin", "HEAD"], cwd);
    // line looks like: "ref: refs/heads/main\tHEAD"
    const m = r.stdout.match(/^ref:\s+refs\/heads\/([^\s]+)\s+HEAD/m);
    const branch = m?.[1] ? clean(m[1]) : "";
    if (branch) return branch;
  } catch {}

  // 5) Last fallback: detect common defaults locally
  // (Use your existing getBranches if you want; this avoids it.)
  try {
    const r = await git(["branch", "--list", "main"], cwd);
    if (clean(r.stdout)) return "main";
  } catch {}
  try {
    const r = await git(["branch", "--list", "master"], cwd);
    if (clean(r.stdout)) return "master";
  } catch {}

  throw new Error("No default branch found");
};

const checkoutBranch = async (branch: string, directory: string) => {
  await window.cli.run(`git checkout ${branch}`, [], directory);
};

const getCurrentBranch = async (directory: string) => {
  const result = await window.cli.run(
    "git branch --show-current",
    [],
    directory
  );
  return result.stdout.trim();
};

const prune = async (directory: string) => {
  const branches = await getBranches(directory);
  const localBranches = branches.list.filter(
    (item: { hasRemote: boolean }) => !item.hasRemote
  );
  const defaultBranch = await getDefaultBranch(directory);
  await checkoutBranch(defaultBranch, directory);
  for (const branch of localBranches) {
    if (branch.name === defaultBranch) {
      continue;
    }
    await window.cli.run(`git branch -d ${branch.name}`, [], directory);
  }
  return null;
};

const update = async (directory: string, args: string[], add: any) => {
  const currentBranch = await getCurrentBranch(directory);

  let fromBranch = args
    .find((item: string) => item.startsWith("--from"))
    ?.split("=")[1];

  if (!fromBranch) {
    fromBranch = await getDefaultBranch(directory);
  }
  await checkoutBranch(fromBranch, directory);
  await window.cli.run(`git pull origin ${fromBranch}`, [], directory);
  add({
    type: "message",
    key: Date.now() + Math.random(),
    message: `git pull origin ${fromBranch}`,
  });
  await checkoutBranch(currentBranch, directory);
  add({
    type: "message",
    key: Date.now() + Math.random(),
    message: `git checkout ${fromBranch}`,
  });
  await window.cli.run(`git merge ${fromBranch}`, [], directory);
  add({
    type: "message",
    key: Date.now() + Math.random(),
    message: `git checkout ${currentBranch}`,
  });
  await window.cli.run(`git push origin ${currentBranch}`, [], directory);
  add({
    type: "message",
    key: Date.now() + Math.random(),
    message: `git push origin ${currentBranch}`,
  });
};

const aiCommitMessage = async (directory: string) => {
  const PER_FILE_LINE_CAP = 300;
  const TOTAL_LINE_CAP = 1800;

  await window.cli.run(`git add .`, [], directory);

  // --- Pass 1: staged files + metadata ---
  const statusResult = await window.cli.run(
    `git diff --staged --name-status`,
    [],
    directory
  );

  const statusLines = statusResult.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (statusLines.length === 0) {
    return [{ type: "updateCmd", result: "", hide: true }];
  }

  const filesWithMeta: string[] = [];
  const files: string[] = [];

  for (const line of statusLines) {
    const parts = line.split(/\s+/);
    const rawStatus = parts[0];
    const status = rawStatus.replace(/\d+/, "");
    const file = rawStatus.startsWith("R") ? parts[2] : parts[1];
    files.push(file);
    if (!file) continue;

    if (status === "D") {
      filesWithMeta.push(`- ${file} (D)`);
      continue;
    }

    const lineCountResult = await window.cli.run(
      `git show :${file} | wc -l`,
      [],
      directory
    );

    const lineCount = Number(lineCountResult.stdout.trim()) || 0;

    filesWithMeta.push(
      `- ${file} (${status}, ${lineCount.toLocaleString()} lines)`
    );
  }

  // --- Ask AI which files matter ---
  const responseFiles = await axios.post(
    `http://localhost:8085/commit-message-files`,
    { body: filesWithMeta }
  );

  const aiSelected: string[] = responseFiles.data;
  const safeFiles = aiSelected.filter((file) => files.includes(file));

  // --- Pass 2: build diff payload ---
  let totalLines = 0;
  const payloadParts: string[] = [
    "Staged files:",
    ...filesWithMeta,
    "",
    "Diffs:",
  ];

  for (const file of safeFiles) {
    if (totalLines >= TOTAL_LINE_CAP) {
      payloadParts.push(`--- ${file} ---`);
      payloadParts.push(`(diff omitted: total line budget exceeded)`);
      continue;
    }

    const safeFile = file.replace(/"/g, '\\"');

    const diffResult = await window.cli.run(
      `git diff --staged -- "${safeFile}"`,
      [],
      directory
    );

    const diffText = diffResult.stdout;
    const diffLines = diffText.split("\n");

    payloadParts.push(`--- ${file} ---`);

    if (!diffText.trim()) {
      payloadParts.push(`(no textual diff)`);
      continue;
    }

    const remainingBudget = TOTAL_LINE_CAP - totalLines;
    const fileCap = Math.min(PER_FILE_LINE_CAP, remainingBudget);

    if (diffLines.length > fileCap) {
      payloadParts.push(
        ...diffLines.slice(0, fileCap),
        `… diff truncated (${diffLines.length} lines total)`
      );
      totalLines += fileCap;
    } else {
      payloadParts.push(...diffLines);
      totalLines += diffLines.length;
    }
  }

  // --- Final commit message generation ---
  const response = await axios.post(`http://localhost:8085/commit-message`, {
    body: payloadParts.join("\n"),
  });

  return [{ type: "updateCmd", result: response.data, hide: true }];
};

const commit = async (directory: string, args: string[], add: any) => {
  if (args.includes("--pop")) {
    const currentHashResult = await window.cli.run(
      `git rev-parse HEAD`,
      [],
      directory
    );
    const currentHash = currentHashResult.stdout.trim();

    await window.cli.run(`git reset HEAD~`, [], directory);

    const newHashResult = await window.cli.run(
      `git rev-parse HEAD`,
      [],
      directory
    );
    const newHash = newHashResult.stdout.trim();

    return [
      {
        type: "message",
        key: "commitPop",
        message: `Reset HEAD~ (${currentHash.substring(0, 7)} -> ${newHash.substring(0, 7)})`,
      },
    ];
  }

  if (args.includes("--logs")) {
    const flags = args.filter((item: string) => item !== "--logs");
    const result = await getLogs(directory, flags);
    return [{ type: "status", key: "commitLogs", result }];
  }

  if (args.includes("--ai")) {
    return await aiCommitMessage(directory);
  }

  const hasFlags = args.some(
    (item: string) => item.startsWith("--") || item.startsWith("-")
  );

  if (hasFlags) {
    throw new Error("Invalid flags provided");
  }

  if (args.length > 1) {
    throw new Error("Invalid arguments provided");
  }

  const currentBranch = await getCurrentBranch(directory);
  const message = args[0];
  await window.cli.run(`git add .`, [], directory);
  add({
    type: "message",
    key: Date.now() + Math.random(),
    message: `git add .`,
  });
  await window.cli.run(`git commit -m "${message}"`, [], directory);
  add({
    type: "message",
    key: Date.now() + Math.random(),
    message: `git commit -m "${message}"`,
  });
  const hasRemote = await hasRemoteBranch(currentBranch, directory);
  if (hasRemote) {
    await window.cli.run(`git push origin ${currentBranch}`, [], directory);
    add({
      type: "message",
      key: Date.now() + Math.random(),
      message: `git push origin ${currentBranch}`,
    });
  }
  return [
    {
      type: "message",
      key: "commitMessage",
      message: `Committed "${message}"`,
    },
    {
      type: "status",
      key: "gitStatus",
      result: await gitStatus(directory),
      hide: true,
    },
  ];
};

const push = async (directory: string, args: string[]) => {
  const currentBranch = await getCurrentBranch(directory);
  const hasRemote = await hasRemoteBranch(currentBranch, directory);
  if (!hasRemote) {
    await window.cli.run(
      `git push --set-upstream origin ${currentBranch}`,
      [],
      directory
    );
  }
  await window.cli.run(`git push`, [], directory);

  return null;
};

const fetch = async (directory: string) => {
  await window.cli.run(`git fetch -p`, [], directory);
  return [{ type: "message", key: "fetch", message: "Fetched" }];
};

const newBranch = async (directory: string, args: string[]) => {
  const defaultBranch = await getDefaultBranch(directory);
  const parentArg = args
    .find((item: string) => item.startsWith("--parent="))
    ?.split("=")[1];
  const parent = parentArg || defaultBranch;
  await window.cli.run(`git checkout ${parent}`, [], directory);
  await window.cli.run(`git branch ${args[0]}`, [], directory);
  await window.cli.run(`git checkout ${args[0]}`, [], directory);
  return null;
};

const deleteBranch = async (directory: string, args: string[]) => {
  const defaultBranch = await getDefaultBranch(directory);
  const currentBranch = await getCurrentBranch(directory);
  if (!args.length) {
    throw new Error("No flags provided: -r/--remote, -l/--local, -p/--prune");
  }
  if (args.includes("-r") || args.includes("--remote")) {
    await window.cli.run(`git push origin -d ${currentBranch}`, [], directory);
  }

  if (args.includes("-l") || args.includes("--local")) {
    await window.cli.run(`git checkout ${defaultBranch}`, [], directory);
    await window.cli.run(`git branch -D ${currentBranch}`, [], directory);
  }

  if (args.includes("-p") || args.includes("--prune")) {
    await prune(directory);
  }

  await fetch(directory);
  return [
    {
      type: "message",
      key: "deleteBranch",
      message: `Deleted branch "${currentBranch}"`,
    },
  ];
};

type GitFile = { file: string };

type GitStatusResult = {
  modified: GitFile[];
  added: GitFile[];
  deleted: GitFile[];
  renamed: GitFile[];
  copied: GitFile[];
  untracked: GitFile[];
};

const emptyResult = (): GitStatusResult => ({
  modified: [],
  added: [],
  deleted: [],
  renamed: [],
  copied: [],
  untracked: [],
});

const gitStatus = async (directory: string): Promise<GitStatusResult> => {
  const { stdout } = await window.cli.run(
    "git status --porcelain",
    [],
    directory
  );

  const result = emptyResult();

  stdout
    .split("\n")
    .map((line) => line.replace(/\r$/, "")) // keep leading space
    .filter(Boolean)
    .forEach((line) => {
      const code = line.slice(0, 2);
      let rest = line.slice(3);

      // handle rename / copy: "R  old -> new"
      if (rest.includes(" -> ")) {
        rest = rest.split(" -> ").pop()!.trim();
      }

      if (code === "??") {
        result.untracked.push({ file: rest });
        return;
      }

      if (code.includes("M")) result.modified.push({ file: rest });
      if (code.includes("A")) result.added.push({ file: rest });
      if (code.includes("D")) result.deleted.push({ file: rest });
      if (code.includes("R")) result.renamed.push({ file: rest });
      if (code.includes("C")) result.copied.push({ file: rest });
    });

  return result;
};

const stash = async (directory: string) => {
  await window.cli.run(`git add .`, [], directory);
  await window.cli.run(`git stash`, [], directory);
  return null;
};

const ls = async (directory: string) => {
  const result = await window.cli.run("ls", [], directory);
  return result.stdout.split("\n").filter((item: string) => item.trim());
};

const changeDirectory = async (directory: string, context: any) => {
  if (directory === "..") {
    const parent = context.directory.split("/").slice(0, -1).join("/");
    context.setDirectory(parent);
    return await ls(parent);
  } else {
    const path = `${context.directory}/${directory}`;
    const exists = await window.cli.run("ls", [], path);
    if (exists) {
      context.setDirectory(path);
      return await ls(path);
    } else {
      return {
        type: "error",
        data: "Directory does not exist",
        id: Date.now(),
      };
    }
  }
};

const bookmark = async (context: any) => {
  const command = context.args[0];
  if (command === "add") {
    if (!context.args[1]) {
      throw new Error("No bookmark name provided");
    }
    context.setSettings({
      ...context.settings,
      bookmarks: {
        ...(context.settings.bookmarks || {}),
        [context.args[1]]: context.directory,
      },
    });
    return [
      {
        type: "message",
        key: "bookmarkAdd",
        message: `Bookmark ${context.args[1]} set to ${context.directory}`,
      },
    ];
  } else if (command === "go") {
    const directory = context.settings.bookmarks[context.args[1]];
    if (!directory) {
      throw new Error("Bookmark not found");
    }
    context.setDirectory(directory);
    return [
      {
        type: "message",
        key: "bookmarkGo",
        message: `Switched to bookmark ${context.args[1]}`,
      },
    ];
  } else if (command === "list") {
    return [
      {
        type: "output",
        key: "bookmarkList",
        result: Object.keys(context.settings.bookmarks).map((key) => ({
          key,
          value: context.settings.bookmarks[key],
        })),
      },
    ];
  } else if (command == "rm") {
    if (!context.args[1]) {
      throw new Error("No bookmark name provided");
    }
    const bookmarks = { ...context.settings.bookmarks };
    delete bookmarks[context.args[1]];
    context.setSettings({ ...context.settings, bookmarks });
    return [
      {
        type: "message",
        key: "bookmarkRemove",
        message: `Removed bookmark ${context.args[1]}`,
      },
    ];
  } else {
    throw new Error("Invalid command");
  }
};

const openGithub = async (directory: string) => {
  const currentBranch = await getCurrentBranch(directory);
  const base = await window.cli.run(
    `git config remote.origin.url | cut -f2 -d. | tr ':' /`,
    [],
    directory
  );
  const trimmedBase = base.stdout.trim();
  const url = `"https://github.${trimmedBase}/compare/${currentBranch}?expand=1"`;
  await window.cli.run("open", [url], directory);
  return null;
};

const branch = async (directory: string, args: string[]) => {
  let list = [];
  const branchName = args[0];
  if (branchName) {
    await checkoutBranch(branchName, directory);
    list.push({
      type: "message",
      key: "checkout",
      message: `Switched to branch ${branchName}`,
    });
  } else {
    const branches = await getBranches(directory);
    list.push({ type: "status", key: "branches", result: branches });
  }
  return list;
};

const gitCommand = async (args: string[], directory: string) => {
  const result = await window.cli.git(args, directory);
  return result.stdout.trim();
};

const main: any = {
  // TODO
  clear: async (context: any) => {
    if (context.args.includes("-s") || context.args.includes("--stash")) {
      await stash(context.directory);
    }

    if (
      !context.args.length ||
      context.args.includes("-r") ||
      context.args.includes("--results")
    ) {
      context.setResults(new Map());
    }
    return null;
  },
  // TODO
  commit: async (context: any) => {
    const result = await commit(context.directory, context.args, context.add);
    return result;
  },
  // TODO
  branch: async (context: any) => {
    return await branch(context.directory, context.args);
  },
  // TODO
  // checkout: async (context: any) => {
  //   const branch = context.args[0];
  //   await checkoutBranch(branch, context.directory);
  //   return null;
  // },
  // TODO
  push: async (context: any) => {
    const result = await push(context.directory, context.args);
    return result;
  },
  // TODO
  update: async (context: any) => {
    const result = await update(context.directory, context.args, context.add);
    return result;
  },
  fetch: async (context: any) => {
    const result = await fetch(context.directory);
    return result;
  },
  new: async (context: any) => {
    const result = await newBranch(context.directory, context.args);
    return result;
  },
  delete: async (context: any) => {
    const result = await deleteBranch(context.directory, context.args);
    return result;
  },
  status: async (context: any) => {
    const result = await gitStatus(context.directory);
    return [{ type: "status", key: "gitStatus", result }];
  },
  bm: async (context: any) => {
    return await bookmark(context);
  },
  cmds: async (context: any) => null,
  github: async (context: any) => {
    await openGithub(context.directory);
    return null;
  },
};

const commands: any = {
  ...main,
  cmds: async (context: any) => {
    if (context.args[0] === "list") {
      const mainList = Object.keys(main).map((item: string) => ({
        name: item,
        // description: commands[item].description,
      }));

      const custom = Object.keys(context.settings.commands).map(
        (item: string) => ({
          name: item,
          value: context.settings.commands[item],
        })
      );

      const result = {
        main: mainList,
        custom: custom,
      };

      return [{ type: "output", key: "cmds", result }];
    } else if (context.args[0] === "set") {
      const whitelist = ["/terminal", "/code", "/finder"];
      if (
        !whitelist.includes(context.args[1]) ||
        !context.args[2] ||
        !context.args[1].startsWith("/")
      ) {
        throw new Error(`Invalid set command: ${context.args[1]}`);
      }
      const key = context.args[1];
      const value = context.args[2];
      context.setSettings({
        ...context.settings,
        commands: { ...context?.settings?.commands, [key]: value },
      });
      return [
        {
          type: "message",
          key: "set",
          message: `Set ${key} to ${value}`,
          result: context?.settings?.commands?.[key],
        },
      ];
    } else if (context.args[0] === "rm") {
      const key = context.args[1];
      const commands = { ...context?.settings?.commands };
      delete commands[key];
      context.setSettings({
        ...context.settings,
        commands,
      });
      return [{ type: "message", key: "rm", message: `Removed ${key}` }];
    }
  },
  pwd: async (context: any) => {
    console.log("pwd", context.directory);
    return [{ type: "message", key: "pwd", message: context.directory }];
  },
  cd: async (context: any) => {
    const directory = context.args[0];
    const result = await changeDirectory(directory, context);
    return [{ type: "status", key: "directoryList", result }];
  },
  "..": async (context: any) => {
    const result = await changeDirectory("..", context);
    return [{ type: "status", key: "directoryList", result }];
  },
  ls: async (context: any) => {
    const result = await ls(context.directory);
    return [{ type: "status", key: "directoryList", result }];
  },
};

function App() {
  const [settings, setSettings] = useAtom(settingsAtom);
  const settingsRef = useRef(settings);
  const [cmd, setCmd] = useState<string>("");

  const [, loadSettings] = useAtom(loadSettingsAtom);
  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const [loading, setLoading] = useState<boolean>(false);
  const [results, setResults] = useState<any>(new Map());
  const [status, setStatus] = useState<object>({
    message: "",
  });

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const getStatus = async () => {
    if (!settings.directory) return;
    const isInGitResult = await isInGit(settings.directory);
    if (!isInGitResult) {
      setStatus((prev) => ({ ...prev, message: "", isInGit: false }));
      return;
    }
    const statusResult = await window.cli.run(
      "git diff --shortstat",
      [],
      settings.directory
    );
    setStatus((prev) => ({ ...prev, message: statusResult.stdout.trim() }));
  };

  // useDirectoryWatch(settings.directory, getStatus, 250, status?.isInGit);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    setLoading(true);
    e.preventDefault();

    // Parse command line arguments, handling quoted strings
    const parseCommand = (
      input: string
    ): { command: string; args: string[] } => {
      const parts: string[] = [];
      let current = "";
      let inQuotes = false;

      for (let i = 0; i < input.length; i++) {
        const char = input[i];

        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === " " && !inQuotes) {
          if (current.trim()) {
            parts.push(current.trim());
            current = "";
          }
        } else {
          current += char;
        }
      }

      if (current.trim()) {
        parts.push(current.trim());
      }

      const command = parts[0] || "";
      const args = parts.slice(1);

      return { command, args };
    };

    const { command, args } = parseCommand(cmd);

    let dir = settings.directory;
    const _setDirectory = (newDirectory: string) => {
      dir = newDirectory;
      setSettings({ ...settingsRef.current, directory: newDirectory });
    };

    const _setResults = (item: any) => {
      setResults((prev: any) => {
        const newMap = new Map(prev);
        const newItem = { ...item, id: Date.now() };
        newMap.set(item.key, newItem);
        return newMap;
      });
    };

    const context = {
      setDirectory: _setDirectory,
      add: _setResults,
      setResults,
      setStatus,
      command,
      cmd,
      directory: settings.directory,
      settings,
      setSettings,
      args,
    };

    setCmd("");

    try {
      if (command === "git") {
        const data = await gitCommand(context.args, context.directory);
        return [{ type: "message", key: "git", message: data }];
      } else if (
        command.startsWith("/") &&
        command in context?.settings?.commands
      ) {
        await window.cli.run(
          context?.settings?.commands?.[command],
          context.args,
          context.directory
        );
      } else if (commands[command]) {
        const data = await commands[command](context);

        console.log("data", data);

        if (data?.length) {
          const updateCmds = data.filter(
            (item: any) => item.type === "updateCmd"
          );
          const updateCmd = updateCmds.at(-1);
          if (updateCmd) {
            setCmd(`commit "${updateCmd.result}"`);
          }

          const list = data.filter((item: any) => !item.hide);

          const statusList = list.filter((item: any) => item.type === "status");
          if (statusList.length) {
            setStatus((prev) => {
              const newStatus: any = { ...prev };
              statusList.forEach((item: any) => {
                newStatus[item.key] = item.result;
              });
              return newStatus;
            });
          }

          setResults((prev: any) => {
            const newMap = new Map(prev);
            const items = list.map((item: any) => ({
              type: item.type,
              key: item.key,
              message: item.message || "",
              result: item.result || [],
              id: Date.now(),
            }));
            items.forEach((item: any) => {
              if (item.key) {
                newMap.set(item.key, item);
              }
            });
            return newMap;
          });
        }
      }
    } catch (error) {
      setResults((prev: any) => {
        const newMap = new Map(prev);
        const errorItem = {
          type: "error",
          key: "",
          message: error instanceof Error ? error.message : String(error),
          id: Date.now(),
        };
        // Use id as key for errors since key is empty
        newMap.set(`error-${errorItem.id}`, errorItem);
        return newMap;
      });
    } finally {
      const inGit = await isInGit(dir);
      if (inGit) {
        try {
          getStatus();
          const gitStatusResult = await gitStatus(dir);
          const branches = await getBranches(dir);
          setStatus((prev) => ({
            ...prev,
            branches,
            inGit,
            gitStatus: gitStatusResult || {},
          }));
        } catch (error) {
          console.error(error);
          setStatus((prev) => ({ ...prev, branches: {}, inGit }));
        }
      } else {
        setStatus((prev) => ({ ...prev, branches: {}, inGit }));
      }
      setLoading(false);
    }
  };

  const directoryLast = settings.directory.split("/").pop();

  const onChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value;
    setCmd(newValue);
  };

  const onKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === " " || e.key === "Tab") {
      if (e.key === "Tab") {
        e.preventDefault();
      }
      const spaceCount = cmd.split(" ").length - 1;

      if (spaceCount === 0) {
        const value = cmd.trim();
        const commandList = { ...commands, ...(settings?.commands || {}) };
        const list = Object.keys(commandList).filter((item: string) =>
          item.startsWith(value.toLowerCase())
        );
        const next = list[0];
        if (next) {
          // e.stopPropagation();
          setCmd(next);
        }
      } else if (spaceCount === 1) {
        const split = cmd.split(" ");
        const first = split[0];
        const value = split[1];
        if (first === "branch") {
          const list = status?.branches?.list.filter((item: { name: string }) =>
            item.name.toLowerCase().includes(value.toLowerCase())
          );
          const next = list[0];
          if (next) {
            setCmd(`branch ${next.name}`);
          }
        } else if (first === "cd") {
          const list = await ls(settings.directory);
          const next = list.find((item: string) =>
            item.toLowerCase().startsWith(value.toLowerCase())
          );
          if (next) {
            setCmd(`cd ${next}`);
          }
        }
      }
    }
  };

  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    document.addEventListener("keydown", (e) => {
      if (
        inputRef.current &&
        inputRef.current !== document.activeElement &&
        !e.metaKey
      ) {
        inputRef.current.focus();
      }
    });
    return () => {
      document.removeEventListener("keydown", (e) => {
        if (inputRef.current && inputRef.current !== document.activeElement) {
          inputRef.current.focus();
        }
      });
    };
  }, []);

  const resultsList = Array.from(results.values()).sort(
    (a: any, b: any) => b.id - a.id
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-zinc-950 to-zinc-800">
      <div className="[-webkit-app-region:drag] sticky top-0 z-10 bg-gradient-to-br from-zinc-700 to-zinc-900 px-4 py-2 rounded-md grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-white">/{directoryLast}</p>
          <p className="text-white">{status?.branches?.current}</p>
        </div>
        <form
          onSubmit={handleSubmit}
          style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
        >
          <input
            placeholder="cmds list"
            ref={inputRef}
            disabled={loading}
            value={cmd}
            onChange={onChange}
            onKeyDown={onKeyDown}
            className="cursor-text w-full rounded-md p-2 py-1 bg-neutral-900 text-white outline-none disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200"
            style={
              {
                fontFamily: '"Share Tech Mono", monospace',
                caretColor: "#00ffff",
                caretShape: "block",
              } as React.CSSProperties
            }
          />
        </form>
        <div className="text-white mb-2 flex items-center justify-between gap-2">
          <p className="text-sm text-white">{status?.message}</p>
        </div>
      </div>
      <div className="p-2">
        <Results query={cmd} status={status} results={resultsList} />
      </div>
    </div>
  );
}

export default App;

/*
{results.map((result: any) => (
  <div
    key={result.id || result.command}
    className="p-2 bg-zinc-800 rounded-md mb-2 border border-zinc-700 animate-in"
  >
    {result.type === "error" ? (
      <div className="text-white">
        <p className="text-red-500">{result.data}</p>
      </div>
    ) : result.command === "ls" ||
      result.command === "cd" ||
      result.command === ".." ? (
      <div className="text-white flex items-center gap-2 flex-wrap">
        {result.data.map((item: string) => (
          <div
            key={item}
            className="mb-1 flex items-center justify-between gap-2 hover:bg-neutral-700 cursor-pointer rounded-md p-1"
          >
            <p className="text-sm text-neutral-200">
              {highlightMatches(item, cmd)}
            </p>
          </div>
        ))}
      </div>
    ) : result.command === "/bm" ? (
      <div className="text-white flex items-center gap-2 flex-wrap">
        {result.data.map((item: any) => (
          <div
            key={item.name}
            className="mb-1 flex items-center justify-between gap-2 hover:bg-neutral-700 cursor-pointer rounded-md p-1"
          >
            <p className="text-sm text-neutral-200">{item.name}</p>
          </div>
        ))}
      </div>
    ) : result.command === "status" ? (
      <div className="text-white">
        {Object.keys(result.data).map((key: any) => (
          <div key={key} className="flex items-start gap-2">
            {result.data[key].length ? (
              <>
                <p
                  className={clsx(
                    "w-20 text-right",
                    colorMap[key as keyof typeof colorMap]
                  )}
                >
                  {key}
                </p>
                <div>
                  {result.data[key]?.map((item: any) => (
                    <p className="text-sm text-neutral-200">
                      {item.file}
                    </p>
                  ))}
                </div>
              </>
            ) : null}
          </div>
        ))}
      </div>
    ) : result.command === "logs" ? (
      <div className="text-white">
        {Object.keys(result.data || {}).map((item) => {
          const split = item.split(" ");
          const hash = split[0];
          const message = split.slice(1).join(" ");
          return (
            <div
              key={item}
              className="mb-1 flex items-center justify-between gap-2"
            >
              <p>{message}</p>
              <p className="text-sm text-neutral-200">{hash}</p>
            </div>
          );
        })}
      </div>
    ) : result.command === "bk" ? (
      <div className="text-white">
        {result.data.kind === "add" ? (
          <p className="text-cyan-500">{result.data.message}</p>
        ) : result.data.kind === "go" ? (
          <p className="text-cyan-500">{result.data.message}</p>
        ) : result.data.kind === "rm" ? (
          <p className="text-red-500">{result.data.message}</p>
        ) : result.data.kind === "list" ? (
          <div className="text-white">
            {result.data.message.map((item: any) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-2"
              >
                <p className="text-sm text-neutral-200">{item.value}</p>
                <p className="text-sm text-cyan-200">{item.key}</p>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    ) : result.command === "branch" ? (
      <div className="text-white">
        {status?.branches?.list?.map(
          (item: { hasRemote: boolean; name: string }) => (
            <div key={item.name} className="flex items-center gap-2">
              {item.hasRemote ? (
                <CloudCheckIcon size={16} className="text-cyan-500" />
              ) : (
                <CloudSlashIcon size={16} className="text-orange-500" />
              )}
              <p
                className={
                  item.name === status?.branches?.current
                    ? "text-cyan-500"
                    : ""
                }
              >
                {highlightMatches(item.name, cmd, "checkout")}
              </p>
            </div>
          )
        )}
      </div>
    ) : (
      <div className="text-white">
        <p className="text-cyan-500">{result.data}</p>
      </div>
    )}
  </div>
))}

*/
