import type { GitResult } from "./gitTypes";

export type CommandContext = {
  directory: string;
  args: string[];
  verbose?: boolean;
  add?: (item: any) => void;
  setCmd?: (cmd: string) => void;
  // The verb the user typed; git ops that back several verbs branch on it.
  command?: string;
};

/**
 * Extracts flags (arguments starting with -- or -) from context args
 */
export const getFlags = (
  context: CommandContext,
  filter?: string[]
): string[] => {
  const filtered = filter?.length
    ? context.args.filter((item: string) => !filter?.includes(item))
    : context.args;
  return filtered.filter(
    (item: string) => item.startsWith("--") || item.startsWith("-")
  );
};

/**
 * Parses a flag from context args, supporting:
 *   --flag        → { present: true, value: undefined }
 *   --flag=value  → { present: true, value: "value" }
 *   (absent)      → { present: false, value: undefined }
 *
 * Accepts one or more names (long + short aliases), e.g. getFlag(context, "--show", "-s")
 */
export const getFlag = (
  context: CommandContext,
  ...names: string[]
): { present: boolean; value: string | undefined } => {
  for (let i = 0; i < context.args.length; i++) {
    const arg = context.args[i];
    for (const name of names) {
      if (arg === name) {
        const nextArg = context.args[i + 1];
        const value = nextArg && !nextArg.startsWith("-") ? nextArg : undefined;
        return { present: true, value };
      }
      if (arg.startsWith(`${name}=`)) {
        return { present: true, value: arg.slice(name.length + 1) };
      }
    }
  }
  return { present: false, value: undefined };
};

/**
 * Executes a command and optionally logs it if verbose mode is enabled
 */
export const exec = async (
  context: CommandContext,
  command: string,
  args: string[]
) => {
  const result = await window.cli.run(command, args, context.directory);
  if (context.verbose && context.add) {
    context.add({
      type: "git-message",
      key: Date.now() + Math.random(),
      message: `${command} ${args.join(" ")}`,
      icon: "terminal",
    });
  }
  return result;
};

// A GITHUB_TOKEN inherited from whatever shell launched the app overrides gh's
// keyring auth and fails with "Could not resolve to a Repository", so retry once
// without it. Single spawn — cli:run is `shell: true`.
const PR_FIELDS =
  "state,url,title,number,isDraft,reviewDecision,mergeable,mergeStateStatus,statusCheckRollup,comments,reviews";
const GH_PR_VIEW = `gh pr view --json ${PR_FIELDS}`;
const PR_CMD = `${GH_PR_VIEW} 2>/dev/null || GITHUB_TOKEN= GH_TOKEN= ${GH_PR_VIEW}`;

export interface PrCheck {
  name?: string;
  context?: string;
  status?: string;
  conclusion?: string;
  state?: string;
  detailsUrl?: string;
  targetUrl?: string;
}

export interface PrReviewThread {
  resolved: boolean;
  path: string;
  line: number | null;
  author: string;
  body: string;
  at: string;
}

export interface PrInfo {
  state: string;
  url: string;
  title: string;
  number: number;
  isDraft: boolean;
  reviewDecision: string;
  mergeable: string;
  mergeStateStatus: string;
  statusCheckRollup: PrCheck[] | null;
  comments: { author?: { login: string }; body: string; createdAt: string }[];
  reviews: {
    author?: { login: string };
    body: string;
    state: string;
    submittedAt: string;
  }[];
  threads?: PrReviewThread[];
}

/**
 * The PR for the checked-out branch, or null when it has none (or gh is absent).
 * State matters to callers: gh resolves MERGED and CLOSED PRs too.
 */
export const getPrForBranch = async (
  directory: string
): Promise<PrInfo | null> => {
  try {
    const res = await window.cli.run(PR_CMD, [], directory);
    return JSON.parse(res.stdout);
  } catch {
    return null;
  }
};

// Resolved/unresolved lives on review threads, which `gh pr view --json` has no
// field for — only the GraphQL API exposes isResolved. gh substitutes {owner}
// and {repo} from the directory's remote, so only the number has to be passed.
const THREADS_Q =
  "query($owner:String!,$repo:String!,$number:Int!){repository(owner:$owner,name:$repo){pullRequest(number:$number){reviewThreads(first:100){nodes{isResolved path line comments(first:1){nodes{author{login} body createdAt}}}}}}}";
// jq flattens each thread to its opening comment; indexing null yields null, so
// a deleted author or an empty thread falls through to the defaults.
const THREADS_JQ =
  '[.data.repository.pullRequest.reviewThreads.nodes[] | {resolved:.isResolved, path:.path, line:.line, author:(.comments.nodes[0].author.login // "unknown"), body:(.comments.nodes[0].body // ""), at:(.comments.nodes[0].createdAt // "")}]';

const threadsCmd = (number: number): string =>
  `gh api graphql -F owner='{owner}' -F repo='{repo}' -F number=${number} -f query='${THREADS_Q}' -q '${THREADS_JQ}'`;

/** Review threads for a PR, newest-comment fields flattened. Empty when gh fails. */
export const getPrThreads = async (
  directory: string,
  number: number
): Promise<PrReviewThread[]> => {
  const cmd = threadsCmd(number);
  try {
    const res = await window.cli.run(
      `${cmd} 2>/dev/null || GITHUB_TOKEN= GH_TOKEN= ${cmd}`,
      [],
      directory
    );
    return JSON.parse(res.stdout);
  } catch {
    return [];
  }
};

// ponytail: no token-stripping retry like PR_CMD — `||` would fire a second
// merge whenever the first exits non-zero, including after a merge that landed
// but failed to delete the branch. One attempt, stderr handed back verbatim.
export const mergePr = async (
  directory: string,
  admin = false
): Promise<{ ok: boolean; error: string }> => {
  try {
    const cmd = `gh pr merge --squash --delete-branch${admin ? " --admin" : ""}`;
    await window.cli.run(cmd, [], directory);
    return { ok: true, error: "" };
  } catch (e) {
    // --delete-branch checks out the base branch, fatal from a worktree, so a merge that landed still exits non-zero.
    const after = await getPrForBranch(directory);
    if (after?.state === "MERGED") return { ok: true, error: "" };
    return { ok: false, error: (e as Error).message || "merge failed" };
  }
};

/**
 * Wrapper for git CLI commands
 */
export const git = (args: string[], cwd: string): Promise<GitResult> =>
  window.cli.git(args, cwd) as Promise<GitResult>;

/**
 * Executes a git command and returns the trimmed stdout
 */
export const gitCommand = async (
  args: string[],
  directory: string
): Promise<string> => {
  const result = await window.cli.git(args, directory);
  return result.stdout.trim();
};
