import { atom, getDefaultStore } from "jotai";
import { claudePidOf, openWorkspaceTerminalAtom, terminalsByWorkspaceAtom, terminalStatusAtom } from "./editorStore";
import { dispatchToTerminals, pendingSendsAtom, readiness } from "./terminalSendStore";
import {
  ME,
  boltForkAtom,
  expandBoardRefs,
  cancelledJobs,
  killHops,
  forkFrom,
  hubMembersAtom,
  hubTargetsAtom,
  hubThreadAtom,
  parsePost,
  postAtom,
  runHop,
  submitPostAtom,
  type HubEntry,
  type HubMember,
  type HubStep,
} from "./fleetStore";
import { addWorkspaceTabs, handleToolCall, runPalette } from "../hooks/useMcpBridge";
import { normalizeTab, settingsAtom } from "./directoryStore";
import { ontologyDirectoryAtom } from "./ontologyStore";
import { gitStatusRefreshTriggerAtom } from "./gitStatusTriggerStore";
import { createCommandContext, createCommandRegistry, executeCommand, parseCommand } from "../services/commands";
import {
  answerTail,
  fill,
  listOf,
  matchCommand,
  newId,
  paletteSafe,
  parseAnswer,
  parseScript,
  truthy,
  type BoltCommand,
  type BoltNode,
  type Vars,
} from "../services/boltCommands/types";

export const boltCommandsAtom = atom<BoltCommand[]>([]);

const store = getDefaultStore();
const POLL_MS = 1500;
// A send whose command outruns the poll is never seen busy, so settling has a floor too.
const SETTLE_MS = 6000;
const AGENT_BOOT_MS = 30000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Job = Extract<HubEntry, { kind: "job" }>;

const patchJob = (id: string, fn: (e: Job) => Job) =>
  !cancelledJobs.has(id) &&
  store.set(hubThreadAtom, store.get(hubThreadAtom).map((e) => (e.id === id && e.kind === "job" ? fn(e) : e)));

function openStep(jobId: string, label: string, status: HubStep["status"] = "running"): number {
  let at = -1;
  patchJob(jobId, (e) => {
    at = e.steps.length;
    return { ...e, steps: [...e.steps, { handle: "", label, prompt: "", status, reply: "", startedAt: Date.now() }] };
  });
  return at;
}

const closeStep = (jobId: string, at: number, status: HubStep["status"], reply = "") =>
  patchJob(jobId, (e) => ({ ...e, steps: e.steps.map((s, i) => (i === at ? { ...s, status, reply, endedAt: Date.now() } : s)) }));

const approvals = new Map<string, () => void>();

export const continueApprovalAtom = atom(null, (_get, _set, p: { jobId: string; at: number }) => {
  const key = `${p.jobId}:${p.at}`;
  approvals.get(key)?.();
  approvals.delete(key);
});

export const cancelJobAtom = atom(null, (_get, _set, id: string) => {
  patchJob(id, (e) => ({
    ...e,
    status: "failed",
    error: "Cancelled",
    endedAt: Date.now(),
    steps: e.steps.map((s) => (s.status === "running" || s.status === "waiting" ? { ...s, status: "failed", endedAt: Date.now() } : s)),
  }));
  cancelledJobs.add(id);
  killHops(id);
  for (const [key, resolve] of approvals) {
    if (!key.startsWith(`${id}:`)) continue;
    approvals.delete(key);
    resolve();
  }
});

const SESSION = "session:";

// A workspace member's cwd is its newest terminal's, which can sit below the tab it belongs to.
function tabPathOf(cwd: string): string {
  const settings = store.get(settingsAtom);
  const paths = [...(settings.tabs || []), ...(settings.pinned || [])].map((t) => normalizeTab(t).path);
  const owner = paths.filter((p) => cwd === p || cwd.startsWith(`${p}/`)).sort((a, b) => b.length - a.length)[0];
  if (!owner) throw new Error(`${cwd} is not a workspace tab`);
  return owner;
}

// A handle names a workspace's newest terminal, so a terminal #create made is held by its session id instead.
function sessionMember(sessionId: string): HubMember {
  const known = store.get(hubMembersAtom).find((m) => m.sessionId === sessionId);
  if (known) return known;
  const term = Object.values(store.get(terminalsByWorkspaceAtom)).flat().find((t) => t.sessionId === sessionId);
  if (!term) throw new Error("the terminal it made has closed");
  return { handle: term.cwd.split("/").pop() || "terminal", name: term.name || "terminal", cwd: term.cwd, sessionId };
}

// A slot name, `{slot}`, a `#create … as $x` var, or a literal `@handle` all name a target.
function membersOf(ref: string, vars: Vars): HubMember[] {
  const raw = fill(ref, vars).trim();
  const held = raw.startsWith(SESSION) ? raw : vars[raw.replace(/^[{@]|\}$/g, "")];
  if (typeof held === "string" && held.startsWith(SESSION)) return [sessionMember(held.slice(SESSION.length))];
  const home = store.get(settingsAtom).home;
  const value = (typeof held === "string" ? held : raw).replace(/^~(?=\/|$)/, home || "~");
  if (value.startsWith("/")) {
    const path = value.replace(/\/+$/, "") || "/";
    const tab = store.get(hubTargetsAtom).find((t) => t.kind === "workspace" && t.path === path);
    return tab ? tab.members : [{ handle: path.split("/").pop() || path, name: path, cwd: path, sessionId: null }];
  }
  let h = raw.replace(/^@/, "").toLowerCase();
  const bound = vars[h];
  if (typeof bound === "string") h = bound;
  const target = store.get(hubTargetsAtom).find((t) => t.handle === h);
  if (!target) throw new Error(`no target @${h || ref}`);
  return target.members;
}

// A shell that has not exec'd the agent yet reads as ready, so the next #send would land at the shell prompt.
async function waitForAgent(sessionId: string) {
  for (const start = Date.now(); Date.now() - start < AGENT_BOOT_MS; ) {
    if (store.get(terminalStatusAtom)[sessionId]?.agentPid) return;
    await sleep(POLL_MS);
  }
  throw new Error("the agent did not start within 30s");
}

// Blocked counts as busy: a dialog the user answers in the terminal lets the node carry on.
async function waitIdle(sessionId: string, text: string) {
  const start = Date.now();
  let seenBusy = false;
  let delivered = false;
  let ticks = 0;
  for (;;) {
    await sleep(POLL_MS);
    const r = readiness(store.get(terminalStatusAtom)[sessionId]);
    // A shell that closes after taking the text was closed by it, e.g. `exit`.
    if (r === "gone" && delivered) return;
    if (r === "gone" && Date.now() - start > SETTLE_MS) throw new Error("the terminal closed");
    if (r !== "gone") delivered = !store.get(pendingSendsAtom)[sessionId]?.includes(text);
    if (r !== "ready") {
      seenBusy = true;
      ticks = 0;
      continue;
    }
    ticks += 1;
    if (seenBusy ? ticks >= 2 : Date.now() - start > SETTLE_MS) return;
  }
}

async function lastClaudeMessage(pid: number): Promise<string> {
  const brief = await window.claude.sessionBrief(pid);
  return [...(brief?.messages ?? [])].reverse().find((m) => m.role === "assistant")?.text ?? "";
}

// ponytail: a shell has no message boundary, so its latest message is its last 40 lines minus the prompt.
async function readLatest(sessionId: string): Promise<string> {
  const pid = claudePidOf(store.get(terminalStatusAtom)[sessionId]);
  if (pid) return lastClaudeMessage(pid);
  return ((await window.pty.tail(sessionId, 41)) ?? "").split("\n").slice(0, -1).join("\n").trim();
}

// A shell's output is what follows the last echo of the command, minus the fresh prompt; claude's is its last message.
async function outputOf(sessionId: string, text: string): Promise<string> {
  const pid = claudePidOf(store.get(terminalStatusAtom)[sessionId]);
  if (pid) return lastClaudeMessage(pid);
  const lines = ((await window.pty.tail(sessionId, 400)) ?? "").split("\n");
  const first = text.trim().split("\n")[0];
  const echo = lines.map((l) => l.includes(first)).lastIndexOf(true);
  return echo < 0 ? "" : lines.slice(echo + 1, -1).join("\n").trim();
}

async function type(sessionId: string, text: string) {
  dispatchToTerminals(store.get, store.set, [sessionId], text);
  await waitIdle(sessionId, text);
}

// The palette's own handlers against a target's directory, off-screen: nothing moves the window or fills its results.
async function runPaletteIn(member: HubMember, line: string): Promise<string> {
  const { command, args } = parseCommand(line);
  const out: string[] = [];
  const errors: string[] = [];
  let dir = member.cwd;
  try {
    dir = tabPathOf(member.cwd);
  } catch {
    // A bare #set path has no tab; run in the folder itself.
  }
  const context = createCommandContext(
    dir,
    args,
    store.get(settingsAtom),
    {
      setDirectory: () => {},
      add: (item: any) => item?.message && (item.type === "error" ? errors : out).push(String(item.message)),
      setResults: () => {},
      setStatus: () => {},
      setSettings: (s: any) => store.set(settingsAtom, { ...s, directory: store.get(settingsAtom).directory }),
    },
    command,
    line,
  );
  await executeCommand(command, context, createCommandRegistry());
  store.set(gitStatusRefreshTriggerAtom, (prev: number) => prev + 1);
  if (errors.length) throw new Error(errors.join("; "));
  return [`ran ${line} in ${member.handle}`, ...out].join("\n");
}

// `{:name}` runs the script whose keyword is name and splices its $return; ":calls" is unreachable by fill, so it carries the call chain.
async function callScripts(jobId: string, text: string, vars: Vars): Promise<string> {
  const calls = (vars[":calls"] as string[] | undefined) ?? [];
  let out = text;
  for (const [whole, name] of text.matchAll(/\{:([\w.-]+)\}/g)) {
    const cmd = store.get(boltCommandsAtom).find((c) => c.keyword.toLowerCase() === name.toLowerCase());
    if (!cmd) throw new Error(`no script :${name}`);
    if (calls.includes(cmd.keyword)) throw new Error(`:${name} calls itself`);
    const sub: Vars = { input: "", ":calls": [...calls, cmd.keyword] };
    await runNodes(jobId, parseScript(cmd.script ?? "").nodes, sub);
    out = out.replace(whole, paletteSafe(String(sub.return ?? "")));
  }
  return out;
}

async function inApp(jobId: string, node: Extract<BoltNode, { kind: "in-app" }>, vars: Vars): Promise<string> {
  const arg = (k: string) => fill(node.args[k] ?? "", vars).trim();
  const tool = async (name: string, args: Record<string, unknown>) => {
    const res = await handleToolCall(name, args);
    const text = res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
    if (res.isError) throw new Error(text);
    return text;
  };
  if (node.action === "palette") {
    const line = fill(await callScripts(jobId, node.args.command ?? "", vars), vars, paletteSafe).trim();
    if (!node.args.target) {
      const err = await runPalette(line);
      if (err) throw new Error(err);
      return `ran ${line}`;
    }
    return runPaletteIn(membersOf(node.args.target, vars)[0], line);
  }
  const workspaces = () => store.get(hubTargetsAtom).filter((t) => t.kind === "workspace");
  if (node.action === "tab") {
    const path = arg("path").replace(/\/+$/, "");
    if (!(await window.cli.run("test -d .", [], path).then(() => true, () => false))) throw new Error(`no folder at ${path}`);
    await addWorkspaceTabs([path], arg("group") || null);
    if (node.args.as) vars[node.args.as] = workspaces().find((t) => t.members[0].cwd === path)?.handle ?? path;
    return `tab ${path}${arg("group") ? ` in ${arg("group")}` : ""}`;
  }
  if (node.action === "group") {
    const name = arg("name");
    const handles = listOf(node.args.tabs ?? "", vars);
    const paths = handles.map((h) => tabPathOf(membersOf(h, vars)[0].cwd));
    const settings = store.get(settingsAtom);
    const regroup = (list: unknown[] | undefined) =>
      (list || []).map(normalizeTab).map((t) => (paths.includes(t.path) ? { ...t, group: name } : t));
    const groups = settings.groups || [];
    await store.set(settingsAtom, {
      ...settings,
      tabs: regroup(settings.tabs),
      pinned: regroup(settings.pinned),
      groups: groups.includes(name) ? groups : [...groups, name],
    });
    if (node.args.as) vars[node.args.as] = store.get(hubTargetsAtom).find((t) => t.kind === "group" && t.label === name)?.handle ?? name;
    return `group ${name}: ${handles.join(", ")}`;
  }
  const member = membersOf(node.args.target ?? "", vars)[0];
  switch (node.action) {
    case "createWorktrees": {
      const out = await tool("createWorktrees", {
        cwd: member.cwd,
        branches: listOf(node.args.branches ?? "", vars),
        parent: arg("parent") || undefined,
        group: arg("group") || undefined,
      });
      if (node.args.as) {
        const paths: string[] = (JSON.parse(out).created ?? []).map((c: { path: string }) => c.path);
        vars[node.args.as] = paths.map((p) => workspaces().find((t) => t.members[0].cwd === p)?.handle ?? p);
      }
      return out;
    }
    case "startAgents": {
      const out = await tool("startAgents", { paths: [member.cwd], prompt: arg("prompt") });
      const started: Array<{ sessionId: string }> = JSON.parse(out).started ?? [];
      await Promise.all(started.map((s) => waitForAgent(s.sessionId)));
      if (node.args.as && started[0]) vars[node.args.as] = SESSION + started[0].sessionId;
      return `agent started in ${member.handle}`;
    }
    case "terminal": {
      const sessionId = await store.set(openWorkspaceTerminalAtom, member.cwd);
      if (node.args.as) vars[node.args.as] = SESSION + sessionId;
      if (arg("command")) dispatchToTerminals(store.get, store.set, [sessionId], arg("command"));
      return `terminal opened in ${member.handle}${arg("command") ? `: ${arg("command")}` : ""}`;
    }
  }
}

async function fetchNode(jobId: string, node: Extract<BoltNode, { kind: "fetch" }>, vars: Vars): Promise<string | string[]> {
  const typed = node.as && node.into ? { key: node.into, as: node.as } : null;
  const prompt = fill(node.prompt, vars) + (typed ? answerTail(typed.key, typed.as) : "");
  const answer = (text: string, who: string) => {
    if (!typed) return text;
    const v = parseAnswer(text, typed.key, typed.as);
    if (v === null) throw new Error(`no "${typed.key}" in ${who}: ${text.slice(-200)}`);
    return v;
  };
  if (node.mode === "fresh") {
    const hop = await runHop(store.get(settingsAtom).directory, prompt, null, jobId);
    if (hop.error) throw new Error(hop.error);
    return answer(hop.text, "the answer");
  }
  const member = membersOf(node.target, vars)[0];
  let text: string;
  if (node.mode === "live") {
    const sessionId = member.sessionId;
    const pid = sessionId ? claudePidOf(store.get(terminalStatusAtom)[sessionId]) : null;
    if (!sessionId || !pid) throw new Error(`@${member.handle} has no live claude session`);
    await type(sessionId, prompt);
    const brief = await window.claude.sessionBrief(pid);
    text = [...(brief?.messages ?? [])].reverse().find((m) => m.role === "assistant")?.text ?? "";
  } else {
    const resume = await forkFrom(member, store.get(terminalStatusAtom), "addressee");
    const hop = await runHop(member.cwd, prompt, resume, jobId);
    if (hop.error) throw new Error(hop.error);
    text = hop.text;
  }
  return answer(text, `@${member.handle}'s answer`);
}

function label(node: BoltNode, vars: Vars): string {
  switch (node.kind) {
    case "in-app":
      return `${node.action} ${fill(node.args.target || node.args.command || "", vars)}`.trim();
    case "fetch":
      return `ask${node.mode === "fresh" ? "" : ` ${fill(node.target, vars)}`}${node.into ? ` → ${node.into}${node.as ? `: ${node.as}` : ""}` : ""}`;
    case "send":
      return `send ${fill(node.target, vars)}: ${fill(node.text, vars)}`;
    case "read":
      return `read ${fill(node.target, vars)}`;
    case "for-each":
      return `for each ${node.item} in ${node.over}`;
    case "if":
      return `if ${node.var} ${node.op}${node.op === "equals" ? ` ${node.value}` : ""}`;
    case "approve":
      return "approve";
    case "alert":
      return "alert";
    case "set":
      return `set ${node.into}`;
  }
}

async function runNodes(jobId: string, nodes: BoltNode[], vars: Vars): Promise<void> {
  for (const node of nodes) {
    if (cancelledJobs.has(jobId)) throw new Error("cancelled");
    const at = openStep(jobId, label(node, vars));
    try {
      if (node.kind === "in-app") {
        closeStep(jobId, at, "done", await inApp(jobId, node, vars));
      } else if (node.kind === "fetch") {
        const v = await fetchNode(jobId, node, vars);
        if (node.into) vars[node.into] = v;
        closeStep(jobId, at, "done", Array.isArray(v) ? JSON.stringify(v) : v);
      } else if (node.kind === "send") {
        const text = fill(node.text, vars);
        const members = membersOf(node.target, vars);
        if (node.mode === "headless") {
          const status = store.get(terminalStatusAtom);
          const replies = await Promise.all(
            members.map(async (m) => {
              const hop = await runHop(m.cwd, text, await forkFrom(m, status, "addressee"), jobId);
              if (hop.error) throw new Error(`@${m.handle}: ${hop.error}`);
              return hop.text;
            }),
          );
          if (node.into) vars[node.into] = replies.join("\n\n");
          closeStep(jobId, at, "done", replies.join("\n\n"));
        } else {
          const replies = await Promise.all(
            members.map(async (m) => {
              const sessionId = m.sessionId ?? (await store.set(openWorkspaceTerminalAtom, m.cwd));
              await type(sessionId, text);
              return node.into ? outputOf(sessionId, text) : "";
            }),
          );
          if (node.into) vars[node.into] = replies.join("\n");
          closeStep(jobId, at, "done", node.into ? replies.join("\n") : "");
        }
      } else if (node.kind === "read") {
        const members = membersOf(node.target, vars).filter((m) => m.sessionId);
        if (!members.length) throw new Error(`${fill(node.target, vars)} has no open terminal`);
        const text = (await Promise.all(members.map((m) => readLatest(m.sessionId!)))).join("\n\n");
        if (node.into) vars[node.into] = text;
        closeStep(jobId, at, "done", text);
      } else if (node.kind === "for-each") {
        const items = listOf(node.over, vars);
        closeStep(jobId, at, "done", items.join(", ") || "nothing to run");
        await Promise.all(items.map((it) => runNodes(jobId, node.body, { ...vars, [node.item || "item"]: it })));
      } else if (node.kind === "if") {
        const v = vars[node.var.replace(/^\{|\}$/g, "")];
        const yes =
          node.op === "equals" ? String(v ?? "") === fill(node.value, vars) : node.op === "empty" ? !truthy(v) : truthy(v);
        const shown = Array.isArray(v) ? v.join(", ") : v;
        closeStep(jobId, at, "done", `${yes ? "true → then" : "false → else"} (${node.var.replace(/^\{|\}$/g, "")} = ${shown ? JSON.stringify(shown) : "empty"})`);
        await runNodes(jobId, yes ? node.then : node.else, vars);
      } else if (node.kind === "set") {
        vars[node.into] = fill(node.value, vars);
        closeStep(jobId, at, "done", vars[node.into] as string);
      } else if (node.kind === "alert") {
        const say = fill(node.say, vars);
        void window.lifecycle.notify("Bolt", say);
        closeStep(jobId, at, "done", say);
      } else {
        patchJob(jobId, (e) => ({
          ...e,
          steps: e.steps.map((s, i) => (i === at ? { ...s, status: "waiting", reply: fill(node.say, vars) } : s)),
        }));
        await new Promise<void>((resolve) => approvals.set(`${jobId}:${at}`, resolve));
        closeStep(jobId, at, "done", fill(node.say, vars));
      }
    } catch (err: any) {
      closeStep(jobId, at, "failed", err?.message || String(err));
      throw err;
    }
  }
}

// A palette line's `{:name}`s run as a board job, so their steps show and a failure says why.
export async function expandScripts(line: string): Promise<string> {
  if (!/\{:[\w.-]+\}/.test(line)) return line;
  const jobId = newId("run:");
  store.set(postAtom, { id: jobId, kind: "job", ask: line, to: "palette", run: "palette", from: null, steps: [], status: "running", startedAt: Date.now() });
  try {
    const out = await callScripts(jobId, line, {});
    patchJob(jobId, (e) => ({ ...e, status: "done", endedAt: Date.now() }));
    return out;
  } catch (err: any) {
    patchJob(jobId, (e) => ({ ...e, status: "failed", error: err?.message || String(err), endedAt: Date.now() }));
    throw err;
  }
}

async function runScript(label: string, script: string, text: string, vars: Vars) {
  const jobId = newId("run:");
  store.set(postAtom, { id: jobId, kind: "job", ask: text, to: label, run: label, from: null, steps: [], status: "running", startedAt: Date.now() });
  try {
    await runNodes(jobId, parseScript(script).nodes, vars);
    patchJob(jobId, (e) => ({ ...e, status: "done", endedAt: Date.now() }));
  } catch (err: any) {
    patchJob(jobId, (e) => ({ ...e, status: "failed", error: err?.message || String(err), endedAt: Date.now() }));
  }
}

// A leading @terminal forks its claude; a @workspace or no handle is a fresh session there.
export const chatBoltAtom = atom(null, async (_get, _set, text: string) => {
  const targets = store.get(hubTargetsAtom);
  const { to, body } = parsePost(text, targets.map((t) => t.handle));
  const prompt = expandBoardRefs(body.trim(), store.get(hubThreadAtom), targets);
  if (!prompt) return;
  const jobId = newId("run:");
  store.set(postAtom, { id: jobId, kind: "job", ask: body.trim(), to: to ? `bolt @${to}` : "bolt", run: "bolt", from: null, steps: [], status: "running", startedAt: Date.now() });
  const fail = (error: string) => patchJob(jobId, (e) => ({ ...e, status: "failed", error, endedAt: Date.now() }));
  const cwd = store.get(ontologyDirectoryAtom);
  let runIn = cwd;
  let resume: string | null = null;
  if (to) {
    const member = targets.find((t) => t.handle === to)?.members[0];
    if (!member) return fail(`no target @${to}`);
    runIn = member.cwd;
    if (member.sessionId) {
      resume = await forkFrom(member, store.get(terminalStatusAtom), "addressee");
      if (!resume) return fail(`@${to} has no claude running to fork`);
    }
  }
  const at = openStep(jobId, "claude");
  const hop = await runHop(
    runIn,
    `You are driving the Bolt IDE open at ${cwd}. Do this using only the mcp__bolt__* tools, passing cwd "${cwd}". A "tab" means a workspace tab on its own branch and worktree: create whichever of the three is missing, with createWorktrees. Then reply with one line saying what you did:\n\n${prompt}`,
    resume,
    jobId,
  );
  finishHop(jobId, at, hop, runIn);
});

function finishHop(jobId: string, at: number, hop: Awaited<ReturnType<typeof runHop>>, cwd: string) {
  const said = hop.text.trim().split("\n").pop() ?? "";
  closeStep(jobId, at, hop.error ? "failed" : "done", hop.error || said);
  const hopRef = hop.sessionId ? { sessionId: hop.sessionId, cwd } : undefined;
  if (hopRef) patchJob(jobId, (e) => ({ ...e, hop: hopRef }));
  patchJob(jobId, (e) => ({ ...e, status: hop.error ? "failed" : "done", error: hop.error || undefined, endedAt: Date.now() }));
}

export const replyBoltAtom = atom(null, async (_get, _set, p: { jobId: string; text: string }) => {
  const job = store.get(hubThreadAtom).find((e): e is Job => e.id === p.jobId && e.kind === "job");
  const text = p.text.trim();
  if (!job?.hop || job.status === "running" || !text) return;
  const { sessionId, cwd } = job.hop;
  patchJob(p.jobId, (e) => ({ ...e, status: "running", error: undefined, endedAt: undefined }));
  closeStep(p.jobId, openStep(p.jobId, "you"), "done", text);
  const at = openStep(p.jobId, "claude");
  finishHop(p.jobId, at, await runHop(cwd, text, sessionId, p.jobId), cwd);
});

// Returns true when the text named a Bolt command, so the caller does not also deliver it.
function tryRun(text: string, self?: ComposeSelf): boolean {
  const handles = store.get(hubTargetsAtom).map((t) => t.handle);
  const m = matchCommand(text, store.get(boltCommandsAtom), handles);
  if (!m) return false;
  // A handle resolves to the tab's most recently active terminal; the box was opened on a specific one.
  const first = m.command.targets[0];
  if (self?.sessionId && first && m.bound[first] === self.handle) m.bound[first] = selfRef(self);
  const bad = parseScript(m.command.script ?? "").errors[0];
  if (bad || m.missing.length) {
    store.set(postAtom, { id: newId("say:"), kind: "say", from: ME, text });
    store.set(postAtom, {
      id: newId("say:"),
      kind: "say",
      from: ME,
      error: true,
      text: bad
        ? `${m.command.keyword} has an error on line ${bad.line}: ${bad.message}`
        : `${m.command.keyword} needs ${m.missing.map((s) => `@${s}`).join(", ")}.`,
    });
    return true;
  }
  void runScript(m.command.name || m.command.keyword, m.command.script ?? "", text, { ...m.bound, input: m.input });
  return true;
}

export const submitBoltAtom = atom(null, async (_get, set, text: string) => {
  if (isScript(text)) {
    void runScript("board", text.trim(), text.trim(), { input: "" });
    return;
  }
  if (!tryRun(text)) await set(submitPostAtom, text);
});

export type ComposeSelf = { handle: string; sessionId: string | null };

export const isScript = (text: string) => text.trimStart().startsWith("#");

// A terminal is held by its session so `{this}` stays that exact terminal; a directory tab by its handle.
export const selfRef = (self: ComposeSelf) => (self.sessionId ? SESSION + self.sessionId : self.handle);

// The right-click box: a script runs here, a keyword runs its command with this as t1, anything else forks this.
export const composeSendAtom = atom(null, async (_get, set, p: { text: string; self: ComposeSelf }) => {
  const text = p.text.trim();
  if (!text) return;
  if (isScript(text)) {
    void runScript(`@${p.self.handle}`, text, text, { this: selfRef(p.self), input: "" });
    return;
  }
  if (text.startsWith("@")) return set(submitBoltAtom, text);
  const addressed = `@${p.self.handle} ${text}`;
  if (tryRun(addressed, p.self)) return;
  if (p.self.sessionId) await set(boltForkAtom, { sessionId: p.self.sessionId, text });
  else await set(submitPostAtom, addressed);
});

const FILE = "bolt-commands.json";
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let loaded = false;

export function flushBoltCommands() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (loaded) void window.store.write(FILE, { commands: store.get(boltCommandsAtom) });
}

export async function initBoltCommands(): Promise<() => void> {
  try {
    const saved = await window.store.read(FILE);
    if (Array.isArray(saved?.commands)) store.set(boltCommandsAtom, saved.commands as BoltCommand[]);
  } catch {
    // Nothing saved yet.
  }
  loaded = true;
  window.addEventListener("beforeunload", flushBoltCommands);
  const unsub = store.sub(boltCommandsAtom, () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(flushBoltCommands, 500);
  });
  return () => {
    unsub();
    window.removeEventListener("beforeunload", flushBoltCommands);
  };
}
