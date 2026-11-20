import { atom } from "jotai";
import type { Tab } from "../types/app";
import { normalizeTab, settingsAtom, tabNameFor } from "./directoryStore";
import { openWorkspaceTerminalAtom } from "./editorStore";
import { chooseHomeRepo, groupBranchFor, groupHomeOf, groupKey, withGroupHome } from "../services/workspaces/workspaceActions";
import {
  createBranchWithWorktree,
  getWorktreeContext,
  getWorktreeForBranch,
} from "../services/git/gitWorktreeOperations";
import { getCurrentBranch } from "../services/git/gitOperations";
import { getDefaultBranch } from "../services/git/gitRepositoryOperations";
import { gitCommand } from "../services/git/gitUtils";

export type GroupSession = { group: string; path: string; branch: string; sessionId: string; created: boolean };

// Groups with a start in flight: a second click would cut the same worktree twice.
export const startingGroupsAtom = atom<string[]>([]);

// The group's memories live outside git, keyed by the home path rather than the group
// name so a rename keeps them.
export const groupSessionDir = async (homePath: string): Promise<string> =>
  `${await window.store.path("group-sessions")}/${homePath.replace(/[^a-zA-Z0-9._-]/g, "-")}`;

// One .md per memory, like bolt notes: the file name is the memory's name, which the
// notes strip shows on hover, and the body is the memory.
export const groupMemoriesDir = async (homePath: string): Promise<string> =>
  `${await groupSessionDir(homePath)}/memories`;

export type GroupMemory = { name: string; path: string; mtimeMs: number };

async function listMemories(homePath: string): Promise<GroupMemory[]> {
  const dir = await groupMemoriesDir(homePath);
  const entries: { name: string; isDirectory: boolean }[] = await window.file.readdir(dir).catch(() => []);
  const files = entries.filter((e) => !e.isDirectory && !e.name.startsWith(".") && e.name.endsWith(".md"));
  const memories = await Promise.all(
    files.map(async (e) => {
      const path = `${dir}/${e.name}`;
      const st = await window.file.stat(path);
      return st.exists && st.isFile ? { name: e.name.slice(0, -".md".length), path, mtimeMs: st.mtimeMs } : null;
    }),
  );
  return memories.filter((m): m is GroupMemory => !!m).sort((a, b) => b.mtimeMs - a.mtimeMs);
}

// Each group home's memories, newest edit first, keyed by home path. Re-read by the
// notes poll, since the sessions write them behind Bolt's back.
export const groupMemoriesAtom = atom<Record<string, GroupMemory[]>>({});

export const refreshGroupMemoriesAtom = atom(null, async (get, set) => {
  const settings = get(settingsAtom);
  const groups: string[] = settings.groups || [];
  const tabs = (settings.tabs || []).map(normalizeTab);
  const homes = groups.map((g) => groupHomeOf(tabs, g, groups)).filter((t): t is Tab => !!t);
  const lists = await Promise.all(homes.map((h) => listMemories(h.path)));
  const next = Object.fromEntries(homes.map((h, i) => [h.path, lists[i]]));
  const prev = get(groupMemoriesAtom);
  const same = (a: GroupMemory[] = [], b: GroupMemory[] = []) =>
    a.length === b.length && a.every((m, i) => m.path === b[i].path && m.mtimeMs === b[i].mtimeMs);
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  if ([...keys].some((k) => !same(prev[k], next[k]))) set(groupMemoriesAtom, next);
});

// omp appends this file from its cwd to its system prompt on every start, resume
// included, so every omp opened in the home is the group session, however it was
// launched, and every omp opened in a member can save the group's memories. Excluded
// from git, or a commit would carry it into every member.
const OMP_PROMPT = ".omp/APPEND_SYSTEM.md";

async function writeOmpPrompt(path: string, prompt: string): Promise<void> {
  if (await gitCommand(["ls-files", "--", OMP_PROMPT], path))
    throw new Error(`${path} tracks its own ${OMP_PROMPT}; the group's would overwrite it`);
  // Worktrees share the common dir's exclude, which is fine: the pattern only hides the
  // file where Bolt wrote one.
  const raw = await gitCommand(["rev-parse", "--git-path", "info/exclude"], path);
  const exclude = raw.startsWith("/") ? raw : `${path}/${raw}`;
  const current: string = await window.file.read(exclude).catch(() => "");
  if (!current.split("\n").includes(`/${OMP_PROMPT}`)) {
    await window.file.mkdir(exclude.slice(0, exclude.lastIndexOf("/")));
    await window.file.write(exclude, `${current}${current && !current.endsWith("\n") ? "\n" : ""}/${OMP_PROMPT}\n`);
  }
  await window.file.mkdir(`${path}/.omp`);
  await window.file.write(`${path}/${OMP_PROMPT}`, prompt);
}

async function removeOmpPrompt(path: string): Promise<void> {
  await window.file.delete(`${path}/${OMP_PROMPT}`);
  const left = await window.file.readdir(`${path}/.omp`).catch(() => null);
  if (left && left.length === 0) await window.file.delete(`${path}/.omp`);
}

// Removing a group takes its memories with it, and its former home stops making every
// omp opened there the group session.
export async function deleteGroupSessionData(homePath: string): Promise<void> {
  await window.file.delete(await groupSessionDir(homePath));
  await removeOmpPrompt(homePath);
}

async function readMemories(homePath: string): Promise<{ name: string; body: string }[]> {
  const listed = await listMemories(homePath);
  return Promise.all(
    listed.map(async (m) => ({ name: m.name, body: await window.file.read(m.path).catch((): string => "") })),
  );
}

// Shared by the home's prompt and every member's. The memories are a snapshot from the
// last time Bolt wrote the prompt; several sessions share the folder, so it is the authority.
function groupMemoriesSection(memoriesDir: string, memories: { name: string; body: string }[]): string {
  return [
    `# Group memories`,
    `${memoriesDir} is this group's memory. It outlives your session, every session of this group is given it, and it is deleted when the group is. Facts about this group go there, not in any global or per-repo memory.`,
    `Save a memory when you learn something a later session of this group would need: a decision and why, a convention, which member owns what, the state of the sync, anything the user asks you to remember. Each memory is its own file in that folder: the file name is a short title the user sees on a tile in Bolt (a few words, ending in .md, no slashes), and the body is the memory, a few lines at most. Create the folder if it does not exist. Update a memory by editing its file, forget one by deleting it. Other sessions write there too: list the folder and read a file before relying on it, and never overwrite a file another session wrote without reading it first.`,
    memories.length
      ? `A snapshot of it, which may be behind the folder:\n\n${memories.map((m) => `## ${m.name}\n${m.body.trim()}`).join("\n\n")}`
      : `It was empty when this prompt was written.`,
  ].join("\n\n");
}

// Names the home path rather than leaning on the group name alone: a rename moves the
// tab's group, and the path is how it finds itself. Membership is described by rule
// (a member's mainRepoPath against `repo`), not listed, since it changes without this
// file being rewritten.
export function groupSessionPrompt(
  group: string,
  path: string,
  branch: string,
  repo: string,
  memoriesDir: string,
  memories: { name: string; body: string }[],
): string {
  return [
    [
      `You are a group session for the Bolt workspace group "${group}". Your worktree is ${path}, on the group branch ${branch} of the repo ${repo}. Other sessions of this group may be running in the same worktree.`,
      `The group's other workspace tabs are worktrees for slices of the same work. Membership changes, so read it fresh with the Bolt MCP tool getWorkspaceTabs: your group is the one whose tab with groupHome true has the path ${path}, and every other tab in that group is a member. Each member lists its mainRepoPath, branch, ahead/behind, dirty state and terminals.`,
      `A group can span repos, and its members are of two kinds, which you tell apart by mainRepoPath:`,
      `Branch members have mainRepoPath ${repo}, the same repo as you. You write the shared code on the group branch and keep their branches in sync with it: merge the group branch into branch members that fall behind, and bring a branch member's work into the group branch when the user asks, resolving conflicts yourself.`,
      `Outside members have any other mainRepoPath. There is no shared branch with them: never merge, rebase or cherry-pick between repos. Coordinate them instead: follow their status through getWorkspaceTabs, edit files in an outside member's worktree path when the user asks, and talk to their terminals with sendToTerminals or a board. The contracts shared between the repos (API types, request and response shapes, error codes) are yours to keep consistent: a change on one side of one is not done until the other side matches.`,
      `Shape the group with Bolt's tools: createWorktrees with that group adds tabs, setTabGroup moves tabs in or out, closeTabs closes tabs (their worktrees stay on disk).`,
      `A member whose terminal is working or agent has another session in it: ask before committing, merging or checking out there, and before sending its terminal anything. Never push unless the user asks. Never commit ${OMP_PROMPT}.`,
    ].join(" "),
    groupMemoriesSection(memoriesDir, memories),
  ].join("\n\n");
}

// The group's home is a worktree on its group branch: an existing home is reused,
// else the branch's existing worktree, else a new one cut from the default branch.
// One branch cannot sit in two repos, so a group spanning several gets its home in the
// repo chooseHomeRepo picks, and only that repo's members name the branch: another
// repo's branch names would break a <project>--<slice> root.
async function resolveHome(group: string, members: Tab[]): Promise<{ path: string; branch: string; created: boolean }> {
  if (members.length === 0) throw new Error(`Group ${group} has no tabs to take a repo from`);
  const contexts = await Promise.all(members.map((t) => getWorktreeContext(t.path)));
  const repo = chooseHomeRepo(contexts.map((c) => c.mainRepoPath));
  const inRepo = members.filter((_, i) => contexts[i].mainRepoPath === repo);
  const branches = await Promise.all(inRepo.map((t) => getCurrentBranch(t.path)));
  const branch = groupBranchFor(group, branches.filter(Boolean));
  const existing = await getWorktreeForBranch(branch, repo);
  if (existing) return { path: existing, branch, created: false };
  const parent = await getDefaultBranch(repo);
  const { path } = await createBranchWithWorktree({ directory: repo, args: [], verbose: false }, branch, parent);
  return { path, branch, created: true };
}

// Writes the group's instructions, with a fresh memories snapshot, into its home.
// Called on every start, and by App whenever the set of homes or their group names
// change — so a home made by an older build, or a renamed group, is current before
// anything is opened there, and a plain `o` in the home is a group session.
export async function refreshGroupHome(group: string, path: string, branch?: string): Promise<void> {
  const [memoriesDir, memories, onBranch, context] = await Promise.all([
    groupMemoriesDir(path),
    readMemories(path),
    branch ?? getCurrentBranch(path),
    getWorktreeContext(path),
  ]);
  await writeOmpPrompt(path, groupSessionPrompt(group, path, onBranch, context.mainRepoPath, memoriesDir, memories));
}

// A member's prompt opens with this line. Bolt rewrites or deletes only a member prompt
// that carries it, so a worktree's own untracked APPEND_SYSTEM.md is never touched.
const MEMBER_MARK = "<!-- Bolt group member prompt: rewritten by Bolt, deleted when this tab leaves the group -->";

// A member is not the group session: it gets the memories, and is told the group branch
// and the syncing belong to the home.
function groupMemberPrompt(
  group: string,
  path: string,
  homePath: string,
  memoriesDir: string,
  memories: { name: string; body: string }[],
): string {
  return [
    MEMBER_MARK,
    `You are working in a member of the Bolt workspace group "${group}": your worktree ${path} is one slice of the group's work. The group's session runs in its home worktree ${homePath}; the group branch, merging between members and keeping them in sync are its job, not yours, unless the user asks. Never commit ${OMP_PROMPT}.`,
    groupMemoriesSection(memoriesDir, memories),
  ].join("\n\n");
}

export type GroupMember = { group: string; homePath: string; path: string };

async function writeMemberPrompt({ group, homePath, path }: GroupMember): Promise<void> {
  const current: string | null = await window.file.read(`${path}/${OMP_PROMPT}`).catch(() => null);
  if (current !== null && !current.startsWith(MEMBER_MARK))
    throw new Error(`${path} has its own ${OMP_PROMPT}; not replacing it with the group's`);
  const [memoriesDir, memories] = await Promise.all([groupMemoriesDir(homePath), readMemories(homePath)]);
  await writeOmpPrompt(path, groupMemberPrompt(group, path, homePath, memoriesDir, memories));
}

async function clearMemberPrompt(path: string): Promise<void> {
  const current: string | null = await window.file.read(`${path}/${OMP_PROMPT}`).catch(() => null);
  if (current?.startsWith(MEMBER_MARK)) await removeOmpPrompt(path);
}

// Serialized, so a tab that leaves a group and rejoins can't have its delete land after
// the rewrite. `others` are paths that must not carry a member prompt: Bolt's is removed,
// anything else is left alone.
let memberSync: Promise<void> = Promise.resolve();
export function syncGroupMembers(members: GroupMember[], others: string[]): Promise<void> {
  const run = async () => {
    await Promise.all([
      ...members.map((m) =>
        writeMemberPrompt(m).catch((err) => console.error(`Group member ${m.path}: memories prompt not written`, err)),
      ),
      ...others.map((p) =>
        clearMemberPrompt(p).catch((err) => console.error(`${p}: stale group member prompt not removed`, err)),
      ),
    ]);
  };
  memberSync = memberSync.then(run);
  return memberSync;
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

    await refreshGroupHome(group, resolved.path, resolved.branch);
    const sessionId = await set(openWorkspaceTerminalAtom, resolved.path);
    await window.pty.write(sessionId, (latest.groupAgentCommand || "omp") + "\r");
    return { group, ...resolved, sessionId };
  } finally {
    set(startingGroupsAtom, (s) => s.filter((g) => g !== group));
  }
});
