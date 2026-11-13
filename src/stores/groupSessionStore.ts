import { atom } from "jotai";
import type { Tab } from "../types/app";
import { normalizeTab, settingsAtom, tabNameFor } from "./directoryStore";
import { openWorkspaceTerminalAtom } from "./editorStore";
import { groupBranchFor, groupHomeOf, groupKey, withGroupHome } from "../services/workspaces/workspaceActions";
import {
  createBranchWithWorktree,
  getWorktreeContext,
  getWorktreeForBranch,
} from "../services/git/gitWorktreeOperations";
import { getCurrentBranch } from "../services/git/gitOperations";
import { getDefaultBranch } from "../services/git/gitRepositoryOperations";
import { shellQuote } from "../services/ontology/prompt";

export type GroupSession = { group: string; path: string; branch: string; sessionId: string; created: boolean };

// Groups with a start in flight: a second click would cut the same worktree twice.
export const startingGroupsAtom = atom<string[]>([]);

// Appended to omp's system prompt, so it holds for the whole session rather than
// scrolling out of the first message. Names the home path rather than leaning on the
// group name alone: a rename moves the tab's group, and the path is how it finds itself.
export function groupSessionPrompt(group: string, path: string, branch: string): string {
  return [
    `You are the group session for the Bolt workspace group "${group}". Your worktree is ${path}, on the group branch ${branch}.`,
    `The group's other workspace tabs are worktrees for slices of the same work. You write the shared code on the group branch and keep the group's branches in sync with each other: merge the group branch into members that fall behind, and bring a member's work into the group branch when the user asks, resolving conflicts yourself.`,
    `Membership changes, so read it fresh with the Bolt MCP tool getWorkspaceTabs: your group is the one whose tab with groupHome true has the path ${path}, and every other tab in that group is a member. Each member lists its branch, ahead/behind, dirty state and terminals.`,
    `Shape the group with Bolt's tools: createWorktrees with that group adds tabs, setTabGroup moves tabs in or out, closeTabs closes tabs (their worktrees stay on disk).`,
    `A member whose terminal is working or agent has another session in it: ask before committing, merging or checking out there. Never push unless the user asks.`,
  ].join(" ");
}

// The group's home is a worktree on its group branch: an existing home is reused,
// else the branch's existing worktree, else a new one cut from the default branch.
// Members must share one repo, since one branch cannot sit in two.
async function resolveHome(group: string, members: Tab[]): Promise<{ path: string; branch: string; created: boolean }> {
  if (members.length === 0) throw new Error(`Group ${group} has no tabs to take a repo from`);
  const contexts = await Promise.all(members.map((t) => getWorktreeContext(t.path)));
  const repos = [...new Set(contexts.map((c) => c.mainRepoPath))];
  if (repos.length > 1)
    throw new Error(`Group ${group} spans ${repos.length} repos (${repos.join(", ")}); a group session needs one`);
  const repo = repos[0];
  const branches = await Promise.all(members.map((t) => getCurrentBranch(t.path)));
  const branch = groupBranchFor(group, branches.filter(Boolean));
  const existing = await getWorktreeForBranch(branch, repo);
  if (existing) return { path: existing, branch, created: false };
  const parent = await getDefaultBranch(repo);
  const { path } = await createBranchWithWorktree({ directory: repo, args: [], verbose: false }, branch, parent);
  return { path, branch, created: true };
}

export const startGroupSessionAtom = atom(null, async (get, set, group: string): Promise<GroupSession> => {
  const before = get(settingsAtom);
  const groups: string[] = before.groups || [];
  if (!groups.includes(group)) throw new Error(`No group named ${group}`);
  if (get(startingGroupsAtom).includes(group)) throw new Error(`Group ${group} is already starting its session`);

  set(startingGroupsAtom, (s) => [...s, group]);
  try {
    const tabs = (before.tabs || []).map(normalizeTab);
    const home = groupHomeOf(tabs, group, groups);
    const resolved = home
      ? { path: home.path, branch: await getCurrentBranch(home.path), created: false }
      : await resolveHome(group, tabs.filter((t) => groupKey(t, groups) === group));

    // Re-read: the git work above can take seconds, and other writers ran meanwhile.
    const latest = get(settingsAtom);
    if ((latest.pinned || []).map(normalizeTab).some((t) => t.path === resolved.path))
      throw new Error(`${resolved.path} is pinned; unpin it to make it ${group}'s home`);
    if (!home) {
      const fresh: Tab = { name: tabNameFor(resolved.path), path: resolved.path };
      await set(settingsAtom, {
        ...latest,
        tabs: withGroupHome((latest.tabs || []).map(normalizeTab), latest.groups || [], group, fresh),
      });
    }

    // The prompt goes in a file omp reads, not on the command line: the line is typed
    // before the shell is up, while the tty is still in canonical mode, and macOS cuts
    // canonical input at 1024 bytes (MAX_CANON) — dropping the rest, closing quote and
    // Enter included. Rewritten on every start so it carries the group's current name.
    const dir = await window.store.path("group-sessions");
    await window.file.mkdir(dir);
    const promptFile = `${dir}/${resolved.path.replace(/[^a-zA-Z0-9._-]/g, "-")}.md`;
    await window.file.write(promptFile, groupSessionPrompt(group, resolved.path, resolved.branch));
    const command = `${latest.groupAgentCommand || "omp"} --append-system-prompt ${shellQuote(promptFile)}`;
    const sessionId = await set(openWorkspaceTerminalAtom, resolved.path);
    await window.pty.write(sessionId, command + "\r");
    return { group, ...resolved, sessionId };
  } finally {
    set(startingGroupsAtom, (s) => s.filter((g) => g !== group));
  }
});
