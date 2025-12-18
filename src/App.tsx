import React, { useEffect, useRef, useState } from "react";
import {
  directoryAtom,
  loadSettingsAtom,
  settingsAtom,
} from "./stores/directoryStore";
import { useAtom, getDefaultStore } from "jotai";
import { StatusView } from "./components/StatusView";
import { CloudCheckIcon, CloudSlashIcon, XIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import { Results } from "./components/SwitchResults";
import axios from "axios";
import { useDirectoryWatch } from "./common/useDirectoryWatch";
import { useDirectoryWatcher } from "./common/useDirectoryWatcher";
import { usePorts } from "./common/usePorts";
// const [directory, setDirectory] = useAtom(directoryAtom);
// const [hasDirectory] = useAtom(hasDirectoryAtom);

const getFlags = (context: any, filter?: string[]) => {
  const filtered = filter?.length
    ? context.args.filter((item: string) => !filter?.includes(item))
    : context.args;
  return filtered.filter(
    (item: string) => item.startsWith("--") || item.startsWith("-")
  );
};

const exec = async (context: any, command: string, args: string[]) => {
  const result = await window.cli.run(command, args, context.directory);
  if (context.verbose) {
    context.add({
      type: "git-message",
      key: Date.now() + Math.random(),
      message: `${command} ${args.join(" ")}`,
    });
  }
  return result;
};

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

const checkoutBranch = async (context: any, branch: string) => {
  await exec(context, `git checkout ${branch}`, []);
};

const getCurrentBranch = async (directory: string) => {
  const result = await window.cli.run(
    "git branch --show-current",
    [],
    directory
  );
  return result.stdout.trim();
};

const prune = async (context: any) => {
  const branches = await getBranches(context.directory);
  const localBranches = branches.list.filter(
    (item: { hasRemote: boolean }) => !item.hasRemote
  );
  const defaultBranch = await getDefaultBranch(context.directory);
  if (!defaultBranch) {
    throw new Error("No default branch found");
  }
  await checkoutBranch(context, defaultBranch);
  for (const branch of localBranches) {
    if (branch.name === defaultBranch) {
      continue;
    }
    await exec(context, `git branch -d ${branch.name}`, []);
  }
  return null;
};

const update = async (context: any) => {
  const currentBranch = await getCurrentBranch(context.directory);

  let fromBranch = context.args
    .find((item: string) => item.startsWith("--from"))
    ?.split("=")[1];

  if (!fromBranch) {
    fromBranch = await getDefaultBranch(context.directory);
  }
  await checkoutBranch(context, fromBranch);
  await exec(context, `git pull origin ${fromBranch}`, []);
  await checkoutBranch(context, currentBranch);
  await exec(context, `git merge ${fromBranch}`, []);
  await push(context);
  context.add({
    type: "message",
    key: "update",
    message: `Updated from ${fromBranch} to ${currentBranch}`,
  });
};

const aiCommitMessage = async (context: any) => {
  const directory = context.directory;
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
    context.setCmd("");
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

  context.setCmd(`commit "${response.data}"`);
};

const push = async (context: any) => {
  const currentBranch = await getCurrentBranch(context.directory);
  const hasRemote = await hasRemoteBranch(currentBranch, context.directory);
  if (!hasRemote) {
    await exec(context, `git push --set-upstream origin ${currentBranch}`, []);
    context.add({
      type: "message",
      key: "push",
      message: `Set Upstream "${currentBranch}"`,
    });
  } else {
    await exec(context, `git push`, []);
    context.add({
      type: "message",
      key: "push",
      message: `Pushed "${currentBranch}"`,
    });
  }
};

const commit = async (context: any) => {
  if (context.args.includes("--pop")) {
    const currentHashResult = await exec(context, `git rev-parse HEAD`, []);
    const currentHash = currentHashResult.stdout.trim();

    await exec(context, `git reset HEAD~`, []);

    const newHashResult = await exec(context, `git rev-parse HEAD`, []);
    const newHash = newHashResult.stdout.trim();

    context.add({
      type: "message",
      key: "commitPop",
      message: `Reset HEAD~ (${currentHash.substring(0, 7)} -> ${newHash.substring(0, 7)})`,
    });
    return;
  }

  if (context.args.includes("--logs")) {
    const flags = context.args.filter((item: string) => item !== "--logs");
    const result = await getLogs(context.directory, flags);
    context.add({ type: "status", key: "commitLogs", result });
    return;
  }

  if (context.args.includes("--ai")) {
    return await aiCommitMessage(context.directory);
  }

  const pushFlag =
    context.args.includes("--push") || context.args.includes("-p");

  const flags = getFlags(context, ["--push", "-p"]);
  console.log(flags);

  if (flags.length > 0) {
    throw new Error("Invalid flags provided");
  }

  const nonFlagArgs = context.args.filter(
    (item: string) => !item.startsWith("--") && !item.startsWith("-")
  );

  const currentBranch = await getCurrentBranch(context.directory);
  const message = nonFlagArgs[0];
  await exec(context, `git add .`, []);
  if (message) {
    await exec(context, `git commit -m "${message}"`, []);
    context.add({
      type: "message",
      key: "commitMessage",
      message: `Committed "${message}"`,
    });
  }
  const hasRemote = await hasRemoteBranch(currentBranch, context.directory);
  if (pushFlag || hasRemote) {
    await push(context);
    context.add({
      type: "message",
      key: "push",
      message: `Pushed "${currentBranch}"`,
    });
  }

  context.add({
    type: "status",
    key: "gitStatus",
    result: await gitStatus(context),
    hide: true,
  });
};

const fetch = async (context: any) => {
  await exec(context, `git fetch -p`, []);
  context.add({ type: "message", key: "fetch", message: "Fetched" });
};

const newBranch = async (context: any) => {
  const defaultBranch = await getDefaultBranch(context.directory);
  const parentArg = context.args
    .find((item: string) => item.startsWith("--parent="))
    ?.split("=")[1];
  const parent = parentArg || defaultBranch;
  await exec(context, `git checkout ${parent}`, []);
  await exec(context, `git branch ${context.args[0]}`, []);
  await exec(context, `git checkout ${context.args[0]}`, []);
  return null;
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

const gitStatus = async (context: any): Promise<GitStatusResult> => {
  const { stdout } = await exec(context, "git status --porcelain", []);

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

const stash = async (context: any) => {
  await exec(context, `git add .`, []);
  await exec(context, `git stash`, []);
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
    let path = `${context.directory}/${directory}`;
    if (context.args.includes("--absolute")) {
      path = directory;
    }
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
  if (command === "x") {
    const tabs = context.settings.tabs.filter(
      (item: string) => item !== context.directory
    );
    context.setSettings({ ...context.settings, tabs });
    context.add({
      type: "message",
      key: "bookmarkX",
      message: `Removed ${context.directory} from tabs`,
    });
    return null;
  } else if (command === "tab") {
    const tabs = context.settings.tabs || [];
    tabs.push(context.directory);
    context.setSettings({
      ...context.settings,
      tabs,
    });
    context.add({
      type: "message",
      key: "bookmarkTab",
      message: `Added ${context.directory} to tabs`,
    });
    return null;
  } else if (command === "add") {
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
    context.add({
      type: "message",
      key: "bookmarkAdd",
      message: `Bookmark ${context.args[1]} set to ${context.directory}`,
    });
  } else if (command === "go") {
    const directory = context.settings.bookmarks[context.args[1]];
    if (!directory) {
      throw new Error("Bookmark not found");
    }
    context.setDirectory(directory);
    context.add({
      type: "message",
      key: "bookmarkGo",
      message: `Switched to bookmark ${context.args[1]}`,
    });
  } else if (command === "list") {
    context.add({
      type: "output",
      key: "bookmarkList",
      result: Object.keys(context.settings.bookmarks).map((key) => ({
        key,
        value: context.settings.bookmarks[key],
      })),
    });
  } else if (command == "rm") {
    if (!context.args[1]) {
      throw new Error("No bookmark name provided");
    }
    const bookmarks = { ...context.settings.bookmarks };
    delete bookmarks[context.args[1]];
    context.setSettings({ ...context.settings, bookmarks });
    context.add({
      type: "message",
      key: "bookmarkRemove",
      message: `Removed bookmark ${context.args[1]}`,
    });
  } else {
    throw new Error("Invalid command");
  }
};

const openGithub = async (context: any) => {
  const currentBranch = await getCurrentBranch(context.directory);
  const base = await exec(
    context,
    `git config remote.origin.url | cut -f2 -d. | tr ':' /`,
    []
  );
  const trimmedBase = base.stdout.trim();
  const url = `"https://github.${trimmedBase}/compare/${currentBranch}?expand=1"`;
  await exec(context, "open", [url]);
};

const apply = async (context: any) => {
  await exec(context, `git stash apply`, []);
};

const renameBranch = async (context: any) => {
  const currentBranch = await getCurrentBranch(context.directory);
  const newName = context.args[1];
  const hasRemote = await hasRemoteBranch(currentBranch, context.directory);

  // First rename the local branch
  await exec(context, `git branch -m ${newName}`, []);
  context.add({
    type: "message",
    key: "renameBranch",
    message: `Renamed branch ${currentBranch} to ${newName}`,
  });

  // If there's a remote branch, delete the old one and push the new one
  if (hasRemote) {
    await exec(context, `git push origin --delete ${currentBranch}`, []);
    context.add({
      type: "message",
      key: "deleteRemoteBranch",
      message: `Deleted remote branch ${currentBranch}`,
    });
    await exec(context, `git push origin -u ${newName}`, []);
    context.add({
      type: "message",
      key: "renameRemoteBranch",
      message: `Renamed remote branch ${currentBranch} to ${newName}`,
    });
  }
};

const branch = async (context: any) => {
  const branchName = context.args[0];
  const flags = getFlags(context);
  if (flags.includes("--rename")) {
    await renameBranch(context);
  } else if (flags.includes("-u") || flags.includes("--update")) {
    await update(context);
  } else if (flags.includes("--stash")) {
    await stash(context);
    context.add({
      type: "message",
      key: "stash",
      message: "Stashed changes",
    });
  } else if (flags.includes("--apply")) {
    await apply(context);
    context.add({
      type: "message",
      key: "apply",
      message: "Applied changes",
    });
  } else if (flags.includes("-s") || flags.includes("--status")) {
    const result = await gitStatus(context);
    context.add({ type: "status", key: "gitStatus", result });
  } else if (flags.includes("-d") || flags.includes("--delete")) {
    const currentBranch = await getCurrentBranch(context.directory);
    const defaultBranch = await getDefaultBranch(context.directory);
    if (context.args.includes("-r") || context.args.includes("--remote")) {
      await exec(context, `git push origin -d ${currentBranch}`, []);
    } else {
      await exec(context, `git checkout ${defaultBranch}`, []);
      await exec(context, `git branch -D ${currentBranch}`, []);
    }
  } else if (context.args.includes("-p") || context.args.includes("--prune")) {
    await prune(context);
  } else if (flags.includes("-r") || flags.includes("--remote")) {
    await openGithub(context);
  } else if (branchName) {
    if (flags.includes("-n") || flags.includes("--new")) {
      await newBranch(context);
    } else {
      await checkoutBranch(context, branchName);
      context.add({
        type: "message",
        key: "checkout",
        message: `Switched to branch ${branchName}`,
      });
    }
  } else {
    const branches = await getBranches(context.directory);
    context.add({ type: "status", key: "branches", result: branches });
  }
};

const gitCommand = async (args: string[], directory: string) => {
  const result = await window.cli.git(args, directory);
  return result.stdout.trim();
};

const ai = async (context: any) => {
  const command = context.args[0];
  if (command === "commit") {
    context.add({
      type: "message",
      key: "aiCommitMessage",
      message: "AI is generating a commit message...",
    });
    await aiCommitMessage(context);
  } else {
    throw new Error("Invalid command");
  }
};

const main: any = {
  // TODO
  ai: {
    execute: async (context: any) => {
      await ai(context);
    },
  },
  settings: {
    execute: async (context: any) => {
      const command = context.args[0];
      const key = context.args[1];
      let value = context.args[2];
      if (command === "set") {
        if (value === "true" || value === "false") {
          value = value === "true" ? true : false;
        }
        context.setSettings({
          ...context.settings,
          [key]: value,
        });
        context.add({
          type: "message",
          key: "set",
          message: `Set "${key}" to ${value}`,
        });
      }
    },
  },
  clear: {
    execute: async (context: any) => {
      context.setResults({});
    },
  },
  commit: {
    execute: async (context: any) => {
      await commit(context);
      context.add({
        type: "status",
        key: "gitStatus",
        result: await gitStatus(context),
      });
    },
  },
  branch: {
    execute: async (context: any) => {
      await branch(context);
    },
  },
  fetch: {
    execute: async (context: any) => {
      await fetch(context);
      context.add({ type: "message", key: "fetch", message: "Fetched" });
    },
  },
  bm: {
    execute: async (context: any) => {
      return await bookmark(context);
    },
  },
  cmds: {
    execute: async (context: any) => null,
  },
  ports: {
    execute: async (context: any) => {
      const command = context.args[0];
      if (command === "list") {
        context.add({ type: "metadata", key: "ports" });
      } else if (command === "close") {
        const port = context.args[1];
        if (!port) {
          throw new Error("No port provided");
        }
        await window.cli.run(`kill -9 ${port}`, [], context.directory);
        context.add({
          type: "message",
          key: "portsClose",
          message: `Closed port ${port}`,
        });
      } else {
        throw new Error("Invalid command");
      }
    },
  },
};

const commands: any = {
  ...main,
  cmds: {
    execute: async (context: any) => {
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

        context.add({ type: "output", key: "cmds", result });
        return;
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
        context.add({
          type: "message",
          key: "set",
          message: `Set ${key} to ${value}`,
          result: context?.settings?.commands?.[key],
        });
      } else if (context.args[0] === "rm") {
        const key = context.args[1];
        const commands = { ...context?.settings?.commands };
        delete commands[key];
        context.setSettings({
          ...context.settings,
          commands,
        });
        context.add({ type: "message", key: "rm", message: `Removed ${key}` });
      }
    },
  },
  pwd: {
    execute: async (context: any) => {
      console.log("pwd", context.directory);
      context.add({ type: "message", key: "pwd", message: context.directory });
    },
  },
  cd: {
    execute: async (context: any) => {
      const directory = context.args[0];
      const result = await changeDirectory(directory, context);
      context.add({ type: "status", key: "directoryList", result });
    },
  },
  "..": {
    execute: async (context: any) => {
      const result = await changeDirectory("..", context);
      context.add({ type: "status", key: "directoryList", result });
    },
  },
  ls: {
    execute: async (context: any) => {
      const result = await ls(context.directory);
      context.add({ type: "status", key: "directoryList", result });
    },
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
  const [results, setResults] = useState<any>({});

  const [status, setStatus] = useState<object>({
    message: "",
  });

  const ports = usePorts(settings.directory);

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

  const submit = async (cmd: string) => {
    setLoading(true);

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
      let args = parts.slice(1);

      // Expand combined short flags (e.g., '-dr' -> '-d', '-r')
      args = args.flatMap((arg) => {
        // Only split if it's a short flag (starts with '-' but not '--') and has multiple characters
        if (arg.startsWith("-") && !arg.startsWith("--") && arg.length > 2) {
          // Split into individual flags: '-dr' -> ['-d', '-r']
          return arg
            .slice(1)
            .split("")
            .map((char) => `-${char}`);
        }
        return arg;
      });

      return { command, args };
    };

    const { command, args } = parseCommand(cmd);

    let dir = settings.directory;
    const _setDirectory = (newDirectory: string) => {
      dir = newDirectory;
      setSettings({ ...settingsRef.current, directory: newDirectory });
    };

    const _setResults = (item: any) => {
      if (item.type === "metadata") {
        ports.update();
      }

      if (item.type === "status") {
        setStatus((prev: any) => ({ ...prev, [item.key]: item.result }));
      }

      setResults((prev: any) => {
        const newObj = { ...prev };
        const newItem = { ...item, id: Date.now() };
        newObj[item.key] = newItem;
        return newObj;
      });
    };

    const context = {
      setDirectory: _setDirectory,
      add: _setResults,
      setResults,
      setStatus,
      command,
      cmd,
      setCmd,
      directory: settings.directory,
      settings,
      setSettings,
      args,
      verbose: settings.verbose,
    };

    setCmd("");

    try {
      if (command === "git") {
        const data = await gitCommand(context.args, context.directory);
        context.add({ type: "message", key: "git", message: data });
      } else if (
        command.startsWith("/") &&
        command in context?.settings?.commands
      ) {
        await window.cli.run(
          context?.settings?.commands?.[command],
          context.args,
          context.directory
        );
      } else if (commands[command] && context.args.includes("--help")) {
        setResults((prev: any) => ({
          ...prev,
          [command]: { type: "help", key: command, id: Date.now() },
        }));
      } else if (commands[command]) {
        await commands[command].execute(context);
      }
    } catch (error) {
      setResults((prev: any) => {
        const newObj = { ...prev };
        const errorItem = {
          type: "error",
          key: "",
          message: error instanceof Error ? error.message : String(error),
          id: Date.now(),
        };
        // Use id as key for errors since key is empty
        newObj[`error-${errorItem.id}`] = errorItem;
        return newObj;
      });
    } finally {
      // Get the most up-to-date directory from jotai atom synchronously
      const store = getDefaultStore();
      const currentDir = store.get(settingsAtom).directory;
      const inGit = await isInGit(currentDir);
      if (inGit) {
        try {
          getStatus();
          console.log("dir", currentDir);
          const gitStatusResult = await gitStatus({
            ...context,
            directory: currentDir,
          });
          const branches = await getBranches(currentDir);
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

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await submit(cmd);
  };

  const directoryLast = settings.directory.split("/").pop();

  const onChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value;
    setCmd(newValue);
  };

  const inputRef = useRef<HTMLInputElement>(null);
  const cmdRef = useRef(cmd);
  const statusRef = useRef(status);

  useEffect(() => {
    cmdRef.current = cmd;
  }, [cmd]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      console.log(e.metaKey, e.key);

      if (e.key === " " || e.key === "Tab") {
        if (e.key === "Tab") {
          e.preventDefault();
        }
        const spaceCount = cmdRef.current.split(" ").length - 1;

        if (spaceCount === 0) {
          const value = cmdRef.current.trim();
          const commandList = {
            ...commands,
            ...(settingsRef.current?.commands || {}),
          };
          const list = Object.keys(commandList).filter((item: string) =>
            item.startsWith(value.toLowerCase())
          );
          const next = list[0];
          if (next) {
            setCmd(next);
          }
        } else if (spaceCount === 1) {
          const split = cmdRef.current.split(" ");
          const first = split[0];
          const value = split[1];
          if (first === "branch") {
            const list = statusRef.current?.branches?.list.filter(
              (item: { name: string }) =>
                item.name.toLowerCase().includes(value.toLowerCase())
            );
            const next = list[0];
            if (next) {
              setCmd(`branch ${next.name}`);
            }
          } else if (first === "cd") {
            const list = await ls(settingsRef.current.directory);
            const next = list.find((item: string) =>
              item.toLowerCase().startsWith(value.toLowerCase())
            );
            if (next) {
              setCmd(`cd ${next}`);
            }
          }
        }
      } else if (e.ctrlKey && e.key === "c") {
        setCmd("");
      } else if (
        e.metaKey &&
        !isNaN(Number(e.key)) &&
        Number(e.key) >= 1 &&
        Number(e.key) <= 9
      ) {
        const tabIndex = Number(e.key) - 1;
        const tabs = settingsRef.current?.tabs || [];
        if (tabs[tabIndex]) {
          e.preventDefault();
          void submit(`cd ${tabs[tabIndex]} --absolute`);
        }
      }

      if (
        inputRef.current &&
        inputRef.current !== document.activeElement &&
        !e.metaKey
      ) {
        inputRef.current.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const resultsList = Object.values(results).sort(
    (a: any, b: any) => b.id - a.id
  );

  const removeTab = (e: React.MouseEvent<HTMLButtonElement>, tab: string) => {
    e.stopPropagation();
    const tabs = settings.tabs.filter((item: string) => item !== tab);
    setSettings({ ...settings, tabs });
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-zinc-950 to-zinc-800">
      <div className="[-webkit-app-region:drag] sticky top-0 z-10 bg-gradient-to-br from-zinc-700 to-zinc-900 px-4 py-2 rounded-md grid gap-2">
        <div
          className="flex items-center gap-0.5 flex-wrap"
          style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
        >
          {settings?.tabs?.map((tab: string) => (
            <div
              key={tab}
              className={clsx(
                "min-w-max flex items-center justify-between gap-2 rounded-md px-1 hover:bg-neutral-700 cursor-pointer",
                settings.directory === tab ? "bg-indigo-800" : "bg-neutral-800"
              )}
              onClick={() => submit(`cd ${tab} --absolute`)}
            >
              <p key={tab} className="text-white">
                {tab.split("/").pop() || ""}
              </p>
              <button
                onClick={(e) => removeTab(e, tab)}
                className="hover:bg-neutral-800 rounded-md cursor-pointer"
              >
                <XIcon size={16} className="text-white" />
              </button>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-white">/{directoryLast}</p>
          <p className="text-white">{status?.branches?.current}</p>
        </div>
        <form
          onSubmit={handleSubmit}
          style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
        >
          <input
            ref={inputRef}
            disabled={loading}
            value={cmd}
            onChange={onChange}
            className="cursor-text w-full rounded-md p-2 py-1 bg-neutral-900 text-white outline-none disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 disabled:animate-pulse"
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
        <Results
          query={cmd}
          settings={settings}
          status={status}
          results={resultsList}
          key={resultsList[0]?.id}
          metadata={{ ports: ports.data }}
        />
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
