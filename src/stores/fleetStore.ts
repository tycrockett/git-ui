import { atom, getDefaultStore, type Getter } from "jotai";
import {
  columnsStateAtom,
  ensureGroup,
  liveColumnsDirAtom,
  focusChipAtom,
  openWorkspaceTerminalAtom,
  sidebarVisibleAtom,
  switchWorkspaceAtom,
  terminalStatusAtom,
  terminalsByWorkspaceAtom,
  updateGroup,
  FLEET_DIR,
  type Tab,
} from "./editorStore";
import { normalizeTab, settingsAtom } from "./directoryStore";
import { dispatchToTerminals, pendingSendsAtom } from "./terminalSendStore";

export const ME = "me";

export type HubStep = {
  handle: string;
  prompt: string;
  status: "pending" | "running" | "waiting" | "done" | "failed";
  reply: string;
  label?: string;
  startedAt?: number;
  endedAt?: number;
};

export type HubEntry =
  | { id: string; kind: "say"; from: string; text: string; error?: boolean; to?: string }
  | { id: string; kind: "ask"; from: string; text: string; question: string }
  | { id: string; kind: "spawn"; handle: string; cwd: string; sessionId: string }
  | {
      id: string;
      kind: "job";
      ask: string;
      to: string;
      from: string | null;
      delivered?: boolean;
      run?: string;
      startedAt?: number;
      endedAt?: number;
      steps: HubStep[];
      status: "running" | "done" | "failed";
      hop?: { sessionId: string; cwd: string };
      error?: string;
    }
  | { id: string; kind: "result"; cmd: string; items: any[]; done: boolean; note?: string }
  | { id: string; kind: "choice"; title: string; detail?: string; options: ChoiceOption[]; picked?: string; done: boolean }
  | { id: string; kind: "finder"; n: number; done: boolean };

export type ChoiceOption = { key: string; label: string; hint?: string; tone?: string; image?: string };

export const hubThreadAtom = atom<HubEntry[]>([]);

let seq = 0;
export const nextId = () => `hub:${Date.now()}-${++seq}`;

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
  path?: string;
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
    // Tab order numbers the handles: a @backend/2 that renumbered itself as sessions took
    // turns being active would address a different one later.
    const terms = byWs[tab.path] || [];
    const handle = unique(tab.name, tab.path.split("/").filter(Boolean).pop() || "");
    // Addressing the tab means a new terminal in it; an existing one is only ever reached by its own handle.
    const primary: HubMember = { handle, name: tab.name, cwd: tab.path, sessionId: null };
    primaryByPath.set(tab.path, primary);
    targets.push({
      handle,
      kind: "workspace",
      path: tab.path,
      label: tab.name,
      detail: terms.length ? `${terms.length} terminal${terms.length > 1 ? "s" : ""}` : "no terminal yet",
      members: [primary],
    });

    // One terminal deep: `@backend/2` addresses a specific session.
    const taken = new Set<string>();
    terms.forEach((t, i) => {
      const name = slug(t.name || "");
      const suffix = name && !taken.has(name) ? name : String(i + 1);
      taken.add(suffix);
      const own = `${handle}/${suffix}`;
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

// The leading @handles are who the post is for; a later one is who it references, and the hub
// consults those itself rather than leaving the addressee to read a name it cannot reach.
export function parsePost(text: string, handles: string[]) {
  const known = new Set(handles);
  const tos: string[] = [];
  let rest = text;
  for (let lead; (lead = /^\s*@([a-z0-9/-]+)\s*/i.exec(rest)) && known.has(lead[1].toLowerCase()); ) {
    const h = lead[1].toLowerCase();
    if (!tos.includes(h)) tos.push(h);
    rest = rest.slice(lead[0].length);
  }
  const to = tos[0] ?? null;
  const body = to ? rest : text.trim();
  const refs: string[] = [];
  for (const m of body.matchAll(/@([a-z0-9/-]+)/gi)) {
    const h = m[1].toLowerCase();
    if (!tos.includes(h) && known.has(h) && !refs.includes(h)) refs.push(h);
  }
  return { to, tos, refs, body };
}

const cardOf = (thread: HubEntry[], targets: HubTarget[], ref: string) => {
  const sessions = new Set(
    targets.filter((t) => t.handle === ref || t.handle.startsWith(`${ref}/`)).flatMap((t) => t.members.map((m) => m.sessionId)).filter(Boolean),
  );
  for (let i = thread.length - 1; i >= 0; i--) {
    const e = thread[i];
    if (e.kind !== "say" || e.from === ME || e.error) continue;
    if (ref === "latest" || e.from === ref || sessions.has(e.from) || e.text.startsWith(`@${ref}:`)) return e;
  }
  return null;
};

export function boardCards(thread: HubEntry[], targets: HubTarget[]) {
  return [
    { ref: "latest", card: cardOf(thread, targets, "latest") },
    ...targets.map((t) => ({ ref: t.handle, card: cardOf(thread, targets, t.handle) })),
  ].filter((c) => c.card) as { ref: string; card: Extract<HubEntry, { kind: "say" }> }[];
}

export const expandBoardRefs = (text: string, thread: HubEntry[], targets: HubTarget[]) =>
  text.replace(/@board:([a-z0-9/-]+)/gi, (tok, ref: string) => {
    const card = cardOf(thread, targets, ref.toLowerCase());
    return card ? `\n\n[board note]\n${card.text}\n[/board note]\n\n` : tok;
  });

// --- running a hop ---

const textOf = (event: any): string =>
  (event?.message?.content || [])
    .filter((b: any) => b?.type === "text")
    .map((b: any) => b.text)
    .join("\n")
    .trim();

export const cancelledJobs = new Set<string>();
const hopsOf = new Map<string, Set<string>>();

export function killHops(owner: string) {
  for (const id of hopsOf.get(owner) ?? []) void window.agents.cancel(id);
  hopsOf.delete(owner);
}

// One headless claude, resolved when it exits. `resume` forks a live terminal's transcript,
// so the hop reads everything that session knows without typing into its screen.
export function runHop(cwd: string, prompt: string, resume: string | null, owner?: string): Promise<{ text: string; error?: string; sessionId?: string }> {
  if (owner && cancelledJobs.has(owner)) return Promise.resolve({ text: "", error: "cancelled" });
  return new Promise((resolve) => {
    const jobId = nextId();
    if (owner) hopsOf.set(owner, (hopsOf.get(owner) ?? new Set()).add(jobId));
    let out = "";
    let sessionId: string | undefined;
    let settled = false;
    const finish = (r: { text: string; error?: string }) => {
      if (settled) return;
      settled = true;
      if (owner) hopsOf.get(owner)?.delete(jobId);
      off();
      resolve({ ...r, sessionId });
    };
    const off = window.agents.onEvent(({ jobId: id, event }: any) => {
      if (id !== jobId) return;
      if (event?.session_id) sessionId = event.session_id;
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
export async function forkFrom(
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

const ANSWER = "Answer from what this repo actually shows. Be brief and concrete.";

// The addressee does the work in its own session and asks for itself, as many times as it
// turns out to need -- a hub that asked one question up front decided in advance that there
// would be exactly one, and that the work could wait for it.
export function fleetBriefing(self: string, refs: string[], cwd: string) {
  if (refs.length === 0) return "";
  const names = refs.map((r) => `@${r}`).join(", ");
  return ` [fleet: you are @${self}. Reach ${names} with the askFleet tool (cwd: ${cwd}) whenever you need them, and keep going.]`;
}

// Named references make it a briefing, not an errand: the post goes to the live session so
// the work is visible and resumable, and every round-trip shows up in this thread by itself.
export const submitPostAtom = atom(null, async (get, set, text: string) => {
  const targets = get(hubTargetsAtom);
  const byHandle = new Map(targets.map((t) => [t.handle, t]));
  const { tos, refs, body } = parsePost(text, [...byHandle.keys()]);

  set(postAtom, say(ME, text));
  if (!body) return;

  const recipients = tos.map((h) => byHandle.get(h)!).filter(Boolean);
  if (!recipients.length) {
    set(postAtom, say(ME, "No member matched — address a post with @handle."));
    return;
  }

  const reachable = refs.filter((r) => byHandle.get(r));
  const steps = splitSteps(expandBoardRefs(body, get(hubThreadAtom), targets));
  for (const target of recipients) {
    for (const member of target.members) {
      const last = steps.length - 1;
      await set(deliverAtom, {
        member,
        steps: steps.map((s, i) => (i === last ? s + fleetBriefing(target.handle, reachable, member.cwd) : s)),
      });
    }
  }
});

// ponytail: a literal " && " inside a prompt splits it too; add escaping if that bites.
export const splitSteps = (body: string) =>
  body
    .split(/\s+&&\s+/)
    .map((s) => s.trim().replace(/^"([\s\S]*)"$/, "$1"))
    .filter(Boolean);

// Typed into the member's own terminal, spawning one if the workspace has none. A fresh
// shell has no prompt yet, so pendingSendsAtom holds the text until it does.
export const deliverAtom = atom(null, async (get, set, p: { member: HubMember; steps: string[] }) => {
  let sessionId = p.member.sessionId;
  if (!sessionId) {
    try {
      sessionId = await set(openWorkspaceTerminalAtom, p.member.cwd);
    } catch {
      set(postAtom, say(ME, `Could not start a terminal in ${p.member.name}.`));
      return;
    }
    // A real terminal in the real directory, so it can be opened and watched.
    set(postAtom, { id: nextId(), kind: "spawn", handle: p.member.handle, cwd: p.member.cwd, sessionId });
  }
  // Addressed, so it owes one answer back. Watched from here until it gives one.
  awaiting.set(sessionId, {});
  const [first, ...rest] = p.steps;
  dispatchToTerminals(get, set, [sessionId], first);
  // Queued, not dispatched: the terminal still reads ready until the poll sees the first step running.
  if (rest.length) {
    const q = get(pendingSendsAtom);
    set(pendingSendsAtom, { ...q, [sessionId]: [...(q[sessionId] ?? []), ...rest] });
  }
});

// Picks a headless hop back up in a real terminal, where the user can keep talking to it.
export const openHopAtom = atom(null, async (get, set, jobId: string) => {
  const e = get(hubThreadAtom).find((x) => x.id === jobId);
  if (e?.kind !== "job" || !e.hop) return;
  const sessionId = await set(openWorkspaceTerminalAtom, e.hop.cwd);
  dispatchToTerminals(get, set, [sessionId], `${get(settingsAtom).agentCommand || "c"} --resume ${e.hop.sessionId}`);
  set(revealMemberAtom, { cwd: e.hop.cwd, sessionId });
});

// Leave the hub and watch that terminal work. settings.directory is what App's switch effect
// listens to, but it never moved while the fleet was up, so a target it already names needs
// the switch done here instead.
export const revealMemberAtom = atom(null, (get, set, p: { cwd: string; sessionId: string | null }) => {
  if (p.sessionId) set(focusChipAtom, { dir: p.cwd, tabId: `terminal:${p.sessionId}` });
  const settings = get(settingsAtom);
  if (settings.directory === p.cwd) {
    if (get(liveColumnsDirAtom) === FLEET_DIR) set(switchWorkspaceAtom, { from: FLEET_DIR, to: p.cwd });
    return;
  }
  set(settingsAtom, { ...settings, directory: p.cwd });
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

// askFleet carries only a cwd, and a workspace can hold several sessions; the one the hub
// addressed is the one mid-turn and asking.
function askerOf(get: Getter, cwd: string): string | null {
  const path = cwd.replace(/\/+$/, "");
  const addressed = get(hubMembersAtom).find(
    (m) => m.sessionId && awaiting.has(m.sessionId) && (path === m.cwd.replace(/\/+$/, "") || path.startsWith(`${m.cwd.replace(/\/+$/, "")}/`)),
  );
  return addressed?.sessionId ?? null;
}

async function runJob(
  get: Getter,
  set: (a: typeof postAtom, e: HubEntry) => void,
  p: { member: HubMember; ask: string; prompt: string; from: string | null; role: "addressee" | "consulted" },
) {
  const entry: HubEntry = {
    id: nextId(),
    kind: "job",
    ask: p.ask,
    to: p.member.handle,
    from: p.from,
    status: "running",
    startedAt: Date.now(),
    steps: [{ handle: p.member.handle, prompt: p.ask, status: "running", reply: "", startedAt: Date.now() }],
  };
  set(postAtom, entry);

  const resume = await forkFrom(p.member, get(terminalStatusAtom), p.role);
  const hop = await runHop(p.member.cwd, p.prompt, resume, entry.id);
  patch(get, set as never, entry.id, (e) =>
    e.kind === "job" && !cancelledJobs.has(e.id)
      ? {
          ...e,
          status: hop.error ? "failed" : "done",
          error: hop.error,
          endedAt: Date.now(),
          steps: [{ ...e.steps[0], status: hop.error ? "failed" : "done", reply: hop.text || hop.error || "", endedAt: Date.now() }],
        }
      : e,
  );
  return hop;
}

// The clicked terminal's own context does the work, in a fork, so nothing lands on its screen.
export const boltForkAtom = atom(null, async (get, set, p: { sessionId: string; text: string }) => {
  const member = get(hubMembersAtom).find((m) => m.sessionId === p.sessionId);
  if (!member) return;
  const { body, refs } = parsePost(p.text, get(hubTargetsAtom).map((t) => t.handle));
  if (!body.trim()) return;
  await runJob(get, set, {
    member,
    ask: body,
    prompt: expandBoardRefs(body, get(hubThreadAtom), get(hubTargetsAtom)) + fleetBriefing(member.handle, refs, member.cwd),
    from: p.sessionId,
    role: "addressee",
  });
});

// Bracketed paste, so a multi-line reply lands as one message instead of submitting per line.
export const deliverJobAtom = atom(null, (get, set, id: string) => {
  const e = get(hubThreadAtom).find((x) => x.id === id);
  if (e?.kind !== "job" || !e.from || e.delivered) return;
  const reply = e.steps[0]?.reply ?? "";
  dispatchToTerminals(get, set, [e.from], `\x1b[200~[@${e.to} replied] ${reply}\x1b[201~`);
  patch(get, set as never, id, (x) => (x.kind === "job" ? { ...x, delivered: true } : x));
});

export const boltComposeTargetAtom = atom<string | null>(null);

// Opened from inside the app (a directory tab's menu) rather than the native terminal menu.
export const composeRequestAtom = atom<{ n: number; handle: string; sessionId: string | null } | null>(null);

export const settleResultAtom = atom(null, (get, set, p: { id: string; items: any[] }) =>
  patch(get, set as never, p.id, (e) => (e.kind === "result" ? { ...e, items: p.items, done: true } : e)),
);

const THREAD_FILE = "hub-thread.json";
const THREAD_KEEP = 300;
let threadTimer: ReturnType<typeof setTimeout> | null = null;
let threadLoaded = false;

export function flushHubThread() {
  if (threadTimer) clearTimeout(threadTimer);
  threadTimer = null;
  if (!threadLoaded) return;
  // Thumbnails are data URLs; saving them would bloat the file with pictures nobody can act on after a restart.
  const entries = getDefaultStore()
    .get(hubThreadAtom)
    .slice(-THREAD_KEEP)
    .map((e) => (e.kind === "choice" ? { ...e, options: e.options.map(({ image: _image, ...o }) => o) } : e));
  void window.store.write(THREAD_FILE, { entries });
}

// Hops, approvals and palette runs live in memory, so anything mid-flight at shutdown comes back finished.
const settle = (e: HubEntry): HubEntry => {
  if (e.kind === "result" || e.kind === "choice" || e.kind === "finder") return e.done ? e : { ...e, done: true };
  if (e.kind !== "job") return e;
  const steps = e.steps.map((s) => (s.status === "done" || s.status === "failed" ? s : { ...s, status: "failed" as const }));
  return e.status === "running" ? { ...e, steps, delivered: true, status: "failed", error: e.error ?? "Bolt closed while this was running" } : { ...e, delivered: true };
};

export async function initHubThread(): Promise<() => void> {
  const store = getDefaultStore();
  try {
    const saved = await window.store.read(THREAD_FILE);
    if (Array.isArray(saved?.entries)) store.set(hubThreadAtom, [...(saved.entries as HubEntry[]).map(settle), ...store.get(hubThreadAtom)]);
  } catch {
    // Nothing saved yet.
  }
  threadLoaded = true;
  window.addEventListener("beforeunload", flushHubThread);
  const unsub = store.sub(hubThreadAtom, () => {
    if (threadTimer) clearTimeout(threadTimer);
    threadTimer = setTimeout(flushHubThread, 500);
  });
  // Keyed to the atom, not the Palette's unmount: StrictMode's dev remount would cancel a card the moment it opens.
  const unsubPalette = store.sub(boltPaletteAtom, () => {
    if (store.get(boltPaletteAtom)) store.set(sidebarVisibleAtom, true);
    else {
      store.set(cancelChoicesAtom);
      if (store.get(hubThreadAtom).some((e) => e.kind === "finder" && !e.done))
        store.set(hubThreadAtom, store.get(hubThreadAtom).map((e) => (e.kind === "finder" && !e.done ? { ...e, done: true } : e)));
    }
  });
  const directoryAtom = atom((get) => get(settingsAtom).directory);
  const unsubDir = store.sub(directoryAtom, () => {
    if (!navigating) store.set(boltPaletteAtom, null);
  });
  return () => {
    unsub();
    unsubPalette();
    unsubDir();
    window.removeEventListener("beforeunload", flushHubThread);
  };
}

export const finderFoldersAtom = atom<string[]>([]);
export const finderQueryAtom = atom("");

export const finderMatches = (folders: string[], query: string) => {
  const q = query.toLowerCase();
  if (!q) return folders;
  const starts = folders.filter((f) => f.toLowerCase().startsWith(q));
  return [...starts, ...folders.filter((f) => !starts.includes(f) && f.toLowerCase().includes(q))];
};

let navigating = false;
export const navigateInPalette = async (go: () => unknown) => {
  navigating = true;
  try {
    await go();
  } finally {
    navigating = false;
  }
};

export const boltPaletteAtom = atom<{ n: number; self: { handle: string; sessionId: string | null } | null } | null>(null);

// Callbacks can't be saved with the thread, so an open choice's answer lives here until it's picked or cancelled.
const choiceHandlers = new Map<string, { onPick: (key: string | null) => void; opened: boolean }>();

export const askChoiceAtom = atom(
  null,
  (get, set, p: { title: string; detail?: string; options: ChoiceOption[]; onPick: (key: string | null) => void }) => {
    const id = nextId();
    const opened = !get(boltPaletteAtom);
    choiceHandlers.set(id, { onPick: p.onPick, opened });
    set(postAtom, { id, kind: "choice", title: p.title, detail: p.detail, options: p.options, done: false });
    if (opened) set(boltPaletteAtom, { n: Date.now(), self: null });
    return id;
  },
);

export const pickChoiceAtom = atom(null, (get, set, p: { id: string; key: string }) => {
  const handler = choiceHandlers.get(p.id);
  if (!handler) return;
  choiceHandlers.delete(p.id);
  patch(get, set, p.id, (e) => (e.kind === "choice" ? { ...e, picked: p.key, done: true } : e));
  if (handler.opened) set(boltPaletteAtom, null);
  handler.onPick(p.key);
});

export const cancelChoicesAtom = atom(null, (get, set) => {
  if (choiceHandlers.size === 0) return;
  const open = [...choiceHandlers.entries()];
  choiceHandlers.clear();
  set(hubThreadAtom, get(hubThreadAtom).map((e) => (e.kind === "choice" && !e.done ? { ...e, done: true } : e)));
  for (const [, h] of open) h.onPick(null);
});

export const patchChoiceImagesAtom = atom(null, (get, set, p: { id: string; images: Record<string, string> }) =>
  patch(get, set, p.id, (e) => (e.kind === "choice" && !e.done ? { ...e, options: e.options.map((o) => (p.images[o.key] ? { ...o, image: p.images[o.key] } : o)) } : e)),
);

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

    const hop = await runJob(get, set, {
      member: to,
      ask: p.text,
      prompt: `${p.text}\n\n${ANSWER}`,
      from: askerOf(get, p.cwd),
      role: "consulted",
    });
    return hop.error ? `@${to.handle} could not answer: ${hop.error}` : hop.text || `@${to.handle} had no answer.`;
  },
);

// --- the fleet workspace ---

const liveDir = (get: Getter) => get(liveColumnsDirAtom) || get(settingsAtom).directory;

export type BoltPage = "fleet" | "boltManager" | "transcripts";

const PAGE_IDS: Record<BoltPage, string> = { fleet: "fleet:hub", boltManager: "fleet:manager", transcripts: "fleet:transcripts" };

export const enterFleetAtom = atom(null, (get, set, page?: BoltPage) => {
  const from = liveDir(get);
  if (from !== FLEET_DIR) set(switchWorkspaceAtom, { from, to: FLEET_DIR });
  const settings = get(settingsAtom);
  if (settings.home && settings.directory !== settings.home) set(settingsAtom, { ...settings, directory: settings.home });
  if (!page) return;

  const state = get(columnsStateAtom);
  for (const group of state.groups) {
    const i = group.tabs.findIndex((t) => t.mode === page);
    if (i !== -1) {
      set(columnsStateAtom, {
        ...updateGroup(state, group.id, (g) => ({ ...g, activeIndex: i })),
        activeGroupId: group.id,
      });
      return;
    }
  }

  const tab: Tab = {
    id: PAGE_IDS[page],
    mode: page,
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

// --- what comes back ---

// A session the hub spoke to owes exactly one answer, so it is watched from the moment it was
// asked until it gives one -- never past that, or every terminal's every turn would land here.
const awaiting = new Map<string, { anchor?: string }>();

// sessionBrief hands back only the last 8 turns, so the cursor is the text of the turn last
// read rather than an index into a window that slides out from under it.
export function freshReplies(
  messages: Array<{ role: string; text: string }>,
  seen: string | undefined,
): { replies: string[]; anchor: string | undefined } {
  // The first look anchors without appending: the window still holds turns from before the
  // question, and they are not answers to it.
  if (seen === undefined) return { replies: [], anchor: messages[messages.length - 1]?.text };
  const i = messages.map((m) => m.text).lastIndexOf(seen);
  // ponytail: an anchor that aged out of the window costs the turns before the last one.
  const after = i >= 0 ? messages.slice(i + 1) : messages.slice(-1);
  return {
    replies: after.filter((m) => m.role === "assistant").map((m) => m.text),
    anchor: after.length ? after[after.length - 1].text : seen,
  };
}

// Reading a transcript parses a file, so only a terminal that has printed since the last read
// is worth asking about.
const readAt = new Map<string, number>();

export const ingestAsksAtom = atom(null, async (get, set) => {
  const status = get(terminalStatusAtom);
  const live = new Set(
    get(hubMembersAtom).map((m) => m.sessionId).filter((id): id is string => !!id),
  );

  for (const sessionId of live) {
    const info = status[sessionId];
    const watched = awaiting.has(sessionId);
    // Blocked is always worth surfacing; anything else only while an answer is owed.
    if (!info?.claudePid || (!info.needsInput && !watched)) continue;
    if (readAt.get(sessionId) === info.lastOutputAt) continue;
    readAt.set(sessionId, info.lastOutputAt);

    let brief;
    try {
      brief = await window.claude.sessionBrief(info.claudePid);
    } catch {
      continue;
    }
    if (!brief) continue;

    const q = brief.pendingQuestion;
    if (q) {
      // toolUseId is stable while it waits and gone once answered, so it dedupes by itself.
      const id = `ask:${q.toolUseId}`;
      if (!get(hubThreadAtom).some((e) => e.id === id)) {
        set(postAtom, {
          id,
          kind: "ask",
          from: sessionId,
          text: [q.header, q.question].filter(Boolean).join(" — "),
          question: q.question,
        });
      }
      // A question is not the answer it owes, so it stays watched.
      continue;
    }

    if (!watched) continue;
    const seat = awaiting.get(sessionId)!;
    const { replies, anchor } = freshReplies(brief.messages || [], seat.anchor);
    if (anchor !== undefined) seat.anchor = anchor;
    if (replies.length === 0) continue;
    for (const text of replies) set(postAtom, say(sessionId, text));
    // It answered. Back to silence until it is addressed again.
    awaiting.delete(sessionId);
  }
});
