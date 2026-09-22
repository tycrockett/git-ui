import { atom, type Getter } from "jotai";
import {
  columnsStateAtom,
  ensureGroup,
  liveColumnsDirAtom,
  openWorkspaceTerminalAtom,
  switchWorkspaceAtom,
  terminalStatusAtom,
  terminalsByWorkspaceAtom,
  updateGroup,
  FLEET_DIR,
  type Tab,
} from "./editorStore";
import { normalizeTab, settingsAtom } from "./directoryStore";
import { byRecency, dispatchToTerminals } from "./terminalSendStore";

export const ME = "me";

export type HubStep = {
  handle: string;
  prompt: string;
  status: "pending" | "running" | "done" | "failed";
  reply: string;
};

export type HubEntry =
  | { id: string; kind: "say"; from: string; text: string }
  | { id: string; kind: "ask"; from: string; text: string; question: string }
  | {
      id: string;
      kind: "job";
      ask: string;
      to: string;
      steps: HubStep[];
      status: "running" | "done" | "failed";
      error?: string;
    };

export const hubThreadAtom = atom<HubEntry[]>([]);

let seq = 0;
const nextId = () => `hub:${Date.now()}-${++seq}`;

const say = (from: string, text: string): HubEntry => ({ id: nextId(), kind: "say", from, text });

export const postAtom = atom(null, (get, set, entry: HubEntry) =>
  set(hubThreadAtom, [...get(hubThreadAtom), entry]),
);

// A member is one concrete place a line can land. A workspace with nothing running is still
// one: it is asked headlessly, and only a delivery back spawns a terminal.
export type HubMember = {
  handle: string;
  name: string;
  cwd: string;
  sessionId: string | null;
};

// What an @ can name in the workspace panel: a whole group, a tab, or one terminal inside it.
export type HubTarget = {
  handle: string;
  kind: "group" | "workspace" | "terminal";
  label: string;
  detail: string;
  members: HubMember[];
};

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// The sidebar's own name, not the repo: getRepoName resolves a worktree to the shared main
// repo, which would make every worktree of one repo answer to the same handle.
export const hubTargetsAtom = atom<HubTarget[]>((get) => {
  const settings = get(settingsAtom);
  const byWs = get(terminalsByWorkspaceAtom);
  const status = get(terminalStatusAtom);
  const tabs = [...(settings.pinned || []), ...(settings.tabs || [])].map(normalizeTab);

  const seen = new Map<string, number>();
  const unique = (name: string, fallback: string) => {
    const base = slug(name) || slug(fallback) || "terminal";
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  };

  const targets: HubTarget[] = [];
  const primaryByPath = new Map<string, HubMember>();

  for (const tab of tabs) {
    // Tab order numbers the handles, recency only picks the tab's default: a @backend/2 that
    // renumbered itself as sessions took turns being active would address a different one later.
    const terms = byWs[tab.path] || [];
    const newest = byRecency(terms, status)[0];
    const handle = unique(tab.name, tab.path.split("/").filter(Boolean).pop() || "");
    // Addressing the tab means its most recently active terminal -- the one being worked in.
    const primary: HubMember = {
      handle,
      name: tab.name,
      cwd: newest?.cwd ?? tab.path,
      sessionId: newest?.sessionId ?? null,
    };
    primaryByPath.set(tab.path, primary);
    targets.push({
      handle,
      kind: "workspace",
      label: tab.name,
      detail: terms.length ? `${terms.length} terminal${terms.length > 1 ? "s" : ""}` : "no terminal yet",
      members: [primary],
    });

    // One terminal deep: `@backend/2` addresses a specific session rather than the newest.
    if (terms.length < 2) continue;
    terms.forEach((t, i) => {
      const own = `${handle}/${slug(t.name || "") || String(i + 1)}`;
      targets.push({
        handle: own,
        kind: "terminal",
        label: [tab.name, t.name || `terminal ${i + 1}`].join(" · "),
        detail: status[t.sessionId]?.label?.trim() || status[t.sessionId]?.status || "idle",
        members: [{ handle: own, name: t.name || tab.name, cwd: t.cwd, sessionId: t.sessionId }],
      });
    });
  }

  for (const group of settings.groups || []) {
    const members = tabs.filter((t) => t.group === group).map((t) => primaryByPath.get(t.path)!).filter(Boolean);
    if (members.length === 0) continue;
    targets.push({
      handle: unique(group, "group"),
      kind: "group",
      label: group,
      detail: `${members.length} workspaces`,
      members,
    });
  }

  return targets;
});

// Every concrete place a line can land, for resolving a caller's cwd.
export const hubMembersAtom = atom<HubMember[]>((get) =>
  get(hubTargetsAtom).flatMap((t) => t.members),
);

// The first @handle is who the post is for; a later one is who it references, and the hub
// consults those itself rather than leaving the addressee to read a name it cannot reach.
export function parsePost(text: string, handles: string[]) {
  const known = new Set(handles);
  const lead = /^\s*@([a-z0-9/-]+)\s*/i.exec(text);
  const to = lead && known.has(lead[1].toLowerCase()) ? lead[1].toLowerCase() : null;
  const body = to ? text.slice(lead![0].length) : text.trim();
  const refs: string[] = [];
  for (const m of body.matchAll(/@([a-z0-9/-]+)/gi)) {
    const h = m[1].toLowerCase();
    if (h !== to && known.has(h) && !refs.includes(h)) refs.push(h);
  }
  return { to, refs, body };
}

// --- running a hop ---

const textOf = (event: any): string =>
  (event?.message?.content || [])
    .filter((b: any) => b?.type === "text")
    .map((b: any) => b.text)
    .join("\n")
    .trim();

// One headless claude, resolved when it exits. `resume` forks a live terminal's transcript,
// so the hop reads everything that session knows without typing into its screen.
function runHop(cwd: string, prompt: string, resume: string | null): Promise<{ text: string; error?: string }> {
  return new Promise((resolve) => {
    const jobId = nextId();
    let out = "";
    let settled = false;
    const finish = (r: { text: string; error?: string }) => {
      if (settled) return;
      settled = true;
      off();
      resolve(r);
    };
    const off = window.agents.onEvent(({ jobId: id, event }: any) => {
      if (id !== jobId) return;
      if (event?.type === "assistant") {
        const t = textOf(event);
        if (t) out = out ? `${out}\n${t}` : t;
      } else if (event?.type === "done") {
        finish({ text: out, error: event.error || undefined });
      }
    });
    void window.agents
      .run(jobId, cwd, prompt, resume)
      .then((res: any) => { if (res?.error) finish({ text: "", error: res.error }); })
      .catch((err: any) => finish({ text: "", error: String(err?.message || err) }));
  });
}

type Live = { claudePid: number | null; status: string };

// Forking costs a transcript replay and carries whatever that session was arguing about, so
// it has to earn its place: the addressee was named, so its context is the point; a member
// merely consulted only needs it while mid-task, and answers cheaper fresh when idle.
export function shouldFork(info: Live | undefined, role: "addressee" | "consulted") {
  if (!info?.claudePid) return false;
  return role === "addressee" || info.status === "claude" || info.status === "working";
}

// The claude transcript behind a terminal, which is what a fork resumes from.
async function forkFrom(
  member: HubMember,
  status: Record<string, Live | undefined>,
  role: "addressee" | "consulted",
) {
  const info = member.sessionId ? status[member.sessionId] : undefined;
  if (!shouldFork(info, role)) return null;
  try {
    const sessions = await window.claude.sessions(member.cwd);
    return sessions.find((s) => s.pid === info!.claudePid)?.sessionId ?? null;
  } catch {
    return null;
  }
}

const patch = (get: Getter, set: (a: typeof hubThreadAtom, v: HubEntry[]) => void, id: string, fn: (e: HubEntry) => HubEntry) =>
  set(hubThreadAtom, get(hubThreadAtom).map((e) => (e.id === id ? fn(e) : e)));

const ASK_FIRST =
  "Do not make any changes. Answer with only the question you need answered, as one line.";
const ANSWER =
  "Answer from what this repo actually shows. Be brief and concrete.";

// A post with no reference is a plain send; one that names another member becomes a job:
// ask the addressee what to ask, put that to the reference, hand the answer back.
export const submitPostAtom = atom(null, async (get, set, text: string) => {
  const targets = get(hubTargetsAtom);
  const byHandle = new Map(targets.map((t) => [t.handle, t]));
  const { to, refs, body } = parsePost(text, [...byHandle.keys()]);

  set(postAtom, say(ME, text));
  if (!body) return;

  const target = to ? byHandle.get(to) : null;
  if (!target) {
    set(postAtom, say(ME, "No member matched — address a post with @handle."));
    return;
  }

  // A group is told, not asked: orchestration carries one answer back to one addressee.
  if (refs.length === 0 || target.kind === "group") {
    if (refs.length > 0) {
      set(postAtom, say(ME, `@${target.handle} is a group, so this went out as-is. Address one workspace to have the hub ask ${refs.map((r) => `@${r}`).join(", ")}.`));
    }
    for (const member of target.members) await set(deliverAtom, { member, text: body });
    return;
  }

  const addressee = target.members[0];
  const entry: HubEntry = {
    id: nextId(),
    kind: "job",
    ask: text,
    to: target.handle,
    status: "running",
    steps: [
      { handle: target.handle, prompt: body, status: "pending", reply: "" },
      ...refs.map((h) => ({ handle: h, prompt: "", status: "pending" as const, reply: "" })),
    ],
  };
  set(postAtom, entry);

  const status = get(terminalStatusAtom);
  const advance = (i: number, p: Partial<HubStep>) =>
    patch(get, set as never, entry.id, (e) =>
      e.kind === "job" ? { ...e, steps: e.steps.map((s, n) => (n === i ? { ...s, ...p } : s)) } : e,
    );
  const fail = (i: number, why: string) => {
    advance(i, { status: "failed", reply: why });
    patch(get, set as never, entry.id, (e) => (e.kind === "job" ? { ...e, status: "failed", error: why } : e));
  };

  // Hop 1 forks the addressee so it can form the question from what it already knows.
  advance(0, { status: "running" });
  const resume = await forkFrom(addressee, status, "addressee");
  const first = await runHop(addressee.cwd, `${body}\n\n${ASK_FIRST}`, resume);
  if (first.error || !first.text) {
    fail(0, first.error || "no answer");
    return;
  }
  advance(0, { status: "done", reply: first.text });

  let carried = first.text;
  for (let i = 0; i < refs.length; i++) {
    const ref = byHandle.get(refs[i])!;
    advance(i + 1, { status: "running", prompt: carried });
    // A referenced group is asked at its first workspace; every one of them would be N answers.
    const member = ref.members[0];
    const hop = await runHop(member.cwd, `${carried}\n\n${ANSWER}`, await forkFrom(member, status, "consulted"));
    if (hop.error || !hop.text) {
      fail(i + 1, hop.error || "no answer");
      return;
    }
    advance(i + 1, { status: "done", reply: hop.text });
    carried = hop.text;
  }

  patch(get, set as never, entry.id, (e) => (e.kind === "job" ? { ...e, status: "done" } : e));
  // Back to the real session, not the fork: this is the part the addressee has to act on.
  await set(deliverAtom, { member: addressee, text: `@${refs[refs.length - 1]} says: ${carried}` });
});

// Typed into the member's own terminal, spawning one if the workspace has none. A fresh
// shell has no prompt yet, so pendingSendsAtom holds the text until it does.
export const deliverAtom = atom(null, async (get, set, p: { member: HubMember; text: string }) => {
  let sessionId = p.member.sessionId;
  if (!sessionId) {
    try {
      sessionId = await set(openWorkspaceTerminalAtom, p.member.cwd);
    } catch {
      set(postAtom, say(ME, `Could not start a terminal in ${p.member.name}.`));
      return;
    }
  }
  dispatchToTerminals(get, set, [sessionId], p.text);
});

// There is no per-caller identity on an MCP connection, so a child names its own cwd and the
// longest matching workspace is who it is -- a claude started in a subdirectory still resolves.
// Only workspaces are candidates: a directory cannot say which of its terminals is calling.
export function memberForCwd(targets: HubTarget[], cwd: string): HubMember | null {
  const path = cwd.replace(/\/+$/, "");
  let best: HubMember | null = null;
  for (const t of targets) {
    if (t.kind !== "workspace") continue;
    const member = t.members[0];
    const base = member.cwd.replace(/\/+$/, "");
    if (path !== base && !path.startsWith(`${base}/`)) continue;
    if (!best || base.length > best.cwd.replace(/\/+$/, "").length) best = member;
  }
  return best;
}

// What a terminal calls to reach the fleet. The answer goes back as the tool's result rather
// than into its screen, so asking costs the caller nothing but the wait.
export const askFleetAtom = atom(
  null,
  async (get, set, p: { cwd: string; text: string; to?: string }): Promise<string> => {
    const from = memberForCwd(get(hubTargetsAtom), p.cwd);
    set(postAtom, say(from?.sessionId ?? from?.handle ?? ME, from ? `@${from.handle}: ${p.text}` : p.text));

    if (!p.to) return "Posted to the fleet.";

    const target = get(hubTargetsAtom).find((t) => t.handle === p.to!.replace(/^@/, "").toLowerCase());
    if (!target) return `No fleet member called @${p.to}. Post without \`to\` to leave it for the user.`;
    const to = target.members[0];

    const entry: HubEntry = {
      id: nextId(),
      kind: "job",
      ask: p.text,
      to: to.handle,
      status: "running",
      steps: [{ handle: to.handle, prompt: p.text, status: "running", reply: "" }],
    };
    set(postAtom, entry);

    const resume = await forkFrom(to, get(terminalStatusAtom), "consulted");
    const hop = await runHop(to.cwd, `${p.text}\n\n${ANSWER}`, resume);
    patch(get, set as never, entry.id, (e) =>
      e.kind === "job"
        ? {
            ...e,
            status: hop.error ? "failed" : "done",
            error: hop.error,
            steps: [{ ...e.steps[0], status: hop.error ? "failed" : "done", reply: hop.text || hop.error || "" }],
          }
        : e,
    );
    return hop.error ? `@${to.handle} could not answer: ${hop.error}` : hop.text || `@${to.handle} had no answer.`;
  },
);

// --- the fleet workspace ---

const liveDir = (get: Getter) => get(liveColumnsDirAtom) || get(settingsAtom).directory;

export const enterFleetAtom = atom(null, (get, set) => {
  const from = liveDir(get);
  if (from !== FLEET_DIR) set(switchWorkspaceAtom, { from, to: FLEET_DIR });

  const state = get(columnsStateAtom);
  for (const group of state.groups) {
    const i = group.tabs.findIndex((t) => t.mode === "fleet");
    if (i !== -1) {
      set(columnsStateAtom, {
        ...updateGroup(state, group.id, (g) => ({ ...g, activeIndex: i })),
        activeGroupId: group.id,
      });
      return;
    }
  }

  const tab: Tab = {
    id: "fleet:hub",
    mode: "fleet",
    filePath: "",
    content: "",
    language: "",
    isDirty: false,
    diff: null,
  };
  const { state: ensured, groupId } = ensureGroup(state);
  set(
    columnsStateAtom,
    updateGroup(ensured, groupId, (g) => ({ ...g, tabs: [...g.tabs, tab], activeIndex: g.tabs.length })),
  );
});

// --- what needs you ---

// Only a terminal blocked on its own AskUserQuestion posts: a finished turn is not
// something to read, and every assistant turn would be a firehose.
const askedAt = new Map<string, number>();

export const ingestAsksAtom = atom(null, async (get, set) => {
  const status = get(terminalStatusAtom);
  const members = get(hubMembersAtom);

  for (const member of members) {
    const info = member.sessionId ? status[member.sessionId] : null;
    if (!info?.claudePid || !info.needsInput) continue;
    let brief;
    try {
      brief = await window.claude.sessionBrief(info.claudePid);
    } catch {
      continue;
    }
    const q = brief?.pendingQuestion;
    // toolUseId is stable while it waits and gone once answered, so it dedupes by itself.
    if (!q || askedAt.get(member.sessionId!) === Number(q.toolUseId)) continue;
    if (get(hubThreadAtom).some((e) => e.kind === "ask" && e.id === `ask:${q.toolUseId}`)) continue;
    set(postAtom, {
      id: `ask:${q.toolUseId}`,
      kind: "ask",
      from: member.sessionId!,
      text: [q.header, q.question].filter(Boolean).join(" — "),
      question: q.question,
    });
  }
});
