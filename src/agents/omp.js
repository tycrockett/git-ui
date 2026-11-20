import path from "path";
import os from "os";
import fs from "fs/promises";
import ideExtension from "./ompIdeExtension.js?raw";

// omp: no per-process status file. What it keeps instead, per controlling tty, is a
// pointer at the session it is writing — ~/.omp/agent/terminal-sessions/<tty>, the cwd
// on line 1 and the session jsonl on line 2. A new omp on that tty rewrites it and an
// exiting one leaves it behind, so it is only trusted while omp is the tty's foreground
// process, which is the only time pty:status asks.

export const id = "omp";

// argv[0], not a word anywhere in the line: `git commit -m "omp …"` is not omp.
export const match = (args) => path.basename(args.split(/\s+/, 1)[0]) === "omp";

const TERMINAL_SESSIONS_DIR = path.join(os.homedir(), ".omp", "agent", "terminal-sessions");
// The `title` record is line 1, rewritten in place (padded so it never grows past its
// slot), and `session` is line 2 — both always inside the first few KB.
const HEAD_BYTES = 4096;
// Enough to reach the latest assistant turn and, almost always, the last typed prompt.
const TAIL_BYTES = 256 * 1024;

// Puts the file or lines open in Bolt into omp's prompts, as Claude Code's IDE integration
// does for claude (see ompIdeExtension.js). omp loads every module in its user extensions
// dir and has no env var to point at one, so Bolt keeps a copy there; it does nothing in
// a terminal without CLAUDE_CODE_SSE_PORT. Skipped when omp was never run here.
export async function installIdeExtension() {
  const agentDir = path.join(os.homedir(), ".omp", "agent");
  const file = path.join(agentDir, "extensions", "bolt-ide.js");
  try {
    await fs.access(agentDir);
    if ((await fs.readFile(file, "utf8").catch(() => null)) === ideExtension) return;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, ideExtension);
  } catch {}
}

const cache = new Map(); // jsonl path → { mtimeMs, size, info }

async function readRange(file, start, length) {
  const fh = await fs.open(file, "r");
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await fh.read(buf, 0, length, start);
    return buf.toString("utf8", 0, bytesRead);
  } finally {
    await fh.close();
  }
}

function parse(line) {
  try { return JSON.parse(line); } catch { return null; }
}

function promptOf(msg) {
  const c = msg.content;
  const text = typeof c === "string" ? c : Array.isArray(c) ? c.find((b) => b?.type === "text")?.text : null;
  return typeof text === "string" && text.trim() ? text.trim() : null;
}

// The session jsonl omp on this tty is writing, or null.
async function sessionFile(tty) {
  if (!tty || tty === "??") return null;
  try {
    return (await fs.readFile(path.join(TERMINAL_SESSIONS_DIR, tty), "utf8")).split("\n")[1]?.trim() || null;
  } catch {
    return null;
  }
}

// Every prompt typed in this session, oldest first. Read only when the card asks.
export async function prompts(_pid, tty) {
  const file = await sessionFile(tty);
  if (!file) return [];
  let lines;
  try { lines = (await fs.readFile(file, "utf8")).split("\n"); } catch { return []; }
  const out = [];
  for (const line of lines) {
    if (!line.includes('"role":"user"')) continue;
    const msg = parse(line)?.message;
    const p = msg?.role === "user" ? promptOf(msg) : null;
    if (p) out.push(p);
  }
  return out;
}

export async function info(_pid, tty) {
  const file = await sessionFile(tty);
  if (!file) return null;
  let st;
  try { st = await fs.stat(file); } catch { return null; }
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.info;

  let head, tail;
  const start = Math.max(0, st.size - TAIL_BYTES);
  try {
    [head, tail] = await Promise.all([readRange(file, 0, HEAD_BYTES), readRange(file, start, st.size - start)]);
  } catch {
    return null;
  }

  let title = null;
  let sessionId = null;
  for (const line of head.split("\n").slice(0, 2)) {
    const rec = parse(line);
    if (rec?.type === "title" && typeof rec.title === "string" && rec.title.trim()) title = rec.title.trim();
    if (rec?.type === "session" && typeof rec.id === "string") sessionId = rec.id;
  }

  // Walk back to the latest assistant turn. It is waiting on you when it called `ask`
  // and no toolResult carrying that call's id has landed since; a user message reached
  // first means a new turn is already underway.
  const lines = tail.split("\n");
  if (start > 0) lines.shift(); // cut mid-record
  const answered = new Set();
  let needsInput = null;
  let prompt = null;
  for (let i = lines.length - 1; i >= 0 && (needsInput === null || !prompt); i--) {
    if (!lines[i].includes('"message"')) continue; // cheap pre-filter
    const msg = parse(lines[i])?.message;
    if (!msg) continue;
    if (msg.role === "toolResult") {
      if (needsInput === null && msg.toolCallId) answered.add(msg.toolCallId);
    } else if (msg.role === "assistant") {
      if (needsInput === null)
        needsInput = (msg.content || []).some((b) => b?.type === "toolCall" && b.name === "ask" && !answered.has(b.id));
    } else if (msg.role === "user") {
      if (needsInput === null) needsInput = false;
      if (!prompt) prompt = promptOf(msg);
    }
  }
  // A long autonomous run can push the last prompt out of the tail: keep the one we had,
  // or, the first time this session is seen, pay one whole-file read to find it.
  if (!prompt && hit?.info.sessionId === sessionId) prompt = hit.prompt;
  if (!prompt && !hit && start > 0) {
    try {
      const all = (await fs.readFile(file, "utf8")).split("\n");
      for (let i = all.length - 1; i >= 0 && !prompt; i--) {
        if (!all[i].includes('"role":"user"')) continue;
        const msg = parse(all[i])?.message;
        if (msg?.role === "user") prompt = promptOf(msg);
      }
    } catch {}
  }

  const result = {
    label: title ? (prompt ? `${title} · ${prompt}` : title) : prompt,
    prompt,
    needsInput: !!needsInput,
    sessionId,
    // By path, not id: an id resolves only against omp's sessions for the cwd it is
    // started in, and the shell restore respawns may not be where omp was launched.
    resume: file,
  };
  cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, info: result, prompt });
  return result;
}

// Background jobs and subagents of one omp session, for the cards under its terminal.
// Subagents write their own transcript beside the session: <session>/<AgentId>.jsonl, closed
// by a `session_exit` record. Async bash/eval jobs live only in the session jsonl: the tool
// result that backgrounded them (details.async.state "running") and the `async-result`
// message that delivered them. A running bash job's output is in omp's memory, not on disk,
// so its card shows the command until the result lands.
const SESSIONS_DIR = path.join(os.homedir(), ".omp", "agent", "sessions");
// How long a settled job keeps its card.
const LINGER_MS = 2 * 60_000;
// Cards show a tail; the IPC payload is rebuilt every poll.
const MAX_EVENTS = 60;
const MAX_OUTPUT = 4000;
const ASYNC_TOOLS = new Set(["bash", "eval"]);
const FOLLOWER_TTL_MS = 10 * 60_000;

// A jsonl read from where the last poll stopped, folded into `state` record by record. Line 1
// (the title) is rewritten in place at the same size, so growth is all there is to read; a
// shrink means the file was rewritten. Bytes, not strings, across reads: a chunk can end
// inside a multibyte character.
const followers = new Map(); // path → { offset, rest, state, usedAt }

async function follow(file, init, apply) {
  const st = await fs.stat(file);
  let f = followers.get(file);
  if (!f || st.size < f.offset) {
    f = { offset: 0, rest: Buffer.alloc(0), state: init(), usedAt: 0 };
    followers.set(file, f);
  }
  f.usedAt = Date.now();
  if (st.size === f.offset) return f.state;
  const fh = await fs.open(file, "r");
  let buf;
  try {
    buf = Buffer.alloc(st.size - f.offset);
    const { bytesRead } = await fh.read(buf, 0, buf.length, f.offset);
    buf = buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
  f.offset += buf.length;
  const all = f.rest.length ? Buffer.concat([f.rest, buf]) : buf;
  const cut = all.lastIndexOf(10);
  f.rest = Buffer.from(all.subarray(cut + 1));
  if (cut >= 0) {
    for (const line of all.toString("utf8", 0, cut).split("\n")) {
      const rec = parse(line);
      if (rec) apply(f.state, rec);
    }
  }
  return f.state;
}

const newSession = () => ({ calls: new Map(), jobs: new Map(), agentEnds: new Map(), exitAt: 0 });

function textOf(content) {
  if (typeof content === "string") return content;
  return Array.isArray(content) ? content.filter((b) => b?.type === "text").map((b) => b.text).join("\n") : "";
}

// The job's own output, without omp's delivery wrapper: a single delivery opens with a
// "Background job … has completed. / Resume your work …" preamble; a batch holds each job
// under a one-line `── Job <id> (…) ──` heading.
function jobOutput(content, id) {
  let text = textOf(content);
  const at = text.indexOf(`── Job ${id} `);
  if (at >= 0) {
    const start = text.indexOf("\n", at) + 1;
    const next = start ? text.indexOf("\n── Job ", start) : -1;
    text = start ? text.slice(start, next < 0 ? undefined : next) : "";
  } else {
    text = text.replace(/^[\s\S]*?Resume your work using the results? below\.\n/, "");
  }
  text = text.replace(/^<\/?system-notice>$/gm, "").trim();
  return text.length > MAX_OUTPUT ? "…" + text.slice(-MAX_OUTPUT) : text;
}

function applySession(s, rec) {
  const at = Date.parse(rec.timestamp) || 0;
  const msg = rec.type === "message" ? rec.message : null;
  if (msg?.role === "assistant") {
    // What the agent said just before launching a job is usually why it launched it.
    let said = null;
    for (const b of msg.content || []) {
      if (b?.type === "text" && b.text?.trim()) said = b.text.trim();
      else if (b?.type === "toolCall" && ASYNC_TOOLS.has(b.name)) s.calls.set(b.id, { call: b, why: said });
    }
  } else if (msg?.role === "toolResult") {
    const hit = s.calls.get(msg.toolCallId);
    s.calls.delete(msg.toolCallId);
    const a = msg.details?.async;
    if (!hit || a?.state !== "running" || !a.jobId) return;
    const args = hit.call.arguments || {};
    const command = String((hit.call.name === "bash" ? args.command : args.code) ?? "");
    s.jobs.set(a.jobId, {
      id: a.jobId,
      kind: hit.call.name,
      label: a.jobId,
      // The tool call's required one-line intent ("Running full test suite"); eval cells may carry a title instead.
      intent: args.i || args.title || null,
      why: hit.why ? hit.why.slice(0, 400) : null,
      status: "running",
      startedAt: at,
      endedAt: null,
      command,
      output: null,
    });
  } else if (rec.type === "custom_message" && rec.customType === "async-result") {
    for (const j of rec.details?.jobs || []) {
      const job = s.jobs.get(j.jobId);
      if (job) Object.assign(job, { status: j.status || "completed", endedAt: at, output: jobOutput(rec.content, j.jobId) });
      else if (j.type === "task") s.agentEnds.set(j.jobId, j.status || "completed");
    }
  } else if (rec.type === "custom" && rec.customType === "session_exit") {
    // omp exiting takes its jobs with it; a resumed session starts with none.
    s.exitAt = at;
    for (const job of s.jobs.values()) if (job.status === "running") Object.assign(job, { status: "lost", endedAt: at });
  }
}

const newAgent = () => ({ startedAt: 0, lastAt: 0, exitAt: 0, events: [] });

function applyAgent(s, rec) {
  const at = Date.parse(rec.timestamp) || 0;
  if (at) s.lastAt = at;
  if (rec.type === "session") s.startedAt = at;
  else if (rec.type === "custom" && rec.customType === "session_exit") s.exitAt = at;
  else if (rec.type === "message") {
    const m = rec.message;
    // The first user message is the assignment; later ones are steering.
    if (m?.role === "user") {
      const p = promptOf(m);
      if (p) s.events.push({ kind: s.events.length ? "user" : "task", text: p.slice(0, 400) });
    } else if (m?.role === "assistant") {
      for (const b of m.content || []) {
        if (b?.type === "text" && b.text?.trim()) s.events.push({ kind: "text", text: b.text.trim().slice(0, 400) });
        else if (b?.type === "toolCall") s.events.push({ kind: "tool", tool: b.name, text: b.arguments?.i || "" });
      }
    }
    if (s.events.length > MAX_EVENTS) s.events.splice(0, s.events.length - MAX_EVENTS);
  }
}

export async function jobs(file) {
  const resolved = path.resolve(String(file || ""));
  if (!resolved.startsWith(SESSIONS_DIR + path.sep) || !resolved.endsWith(".jsonl")) return [];
  const now = Date.now();
  let s;
  try {
    s = await follow(resolved, newSession, applySession);
  } catch {
    return [];
  }
  const dir = resolved.slice(0, -".jsonl".length);
  let names = [];
  try {
    names = (await fs.readdir(dir)).filter((n) => n.endsWith(".jsonl") && n !== "changes.jsonl");
  } catch {}
  const agents = await Promise.all(
    names.map(async (n) => {
      try {
        return { id: n.slice(0, -".jsonl".length), a: await follow(path.join(dir, n), newAgent, applyAgent) };
      } catch {
        return null;
      }
    }),
  );

  const out = [...s.jobs.values()].map((j) => ({ ...j }));
  for (const it of agents) {
    if (!it) continue;
    const { id, a } = it;
    // No exit record, but quiet since omp itself exited: killed with it.
    const status = a.exitAt ? s.agentEnds.get(id) ?? "completed" : a.lastAt && a.lastAt < s.exitAt ? "lost" : "running";
    const endedAt = a.exitAt || (status === "lost" ? a.lastAt : null);
    out.push({ id, kind: "agent", label: id, status, startedAt: a.startedAt || a.lastAt, endedAt, events: a.events.slice() });
  }

  for (const [f, v] of followers) if (now - v.usedAt > FOLLOWER_TTL_MS) followers.delete(f);
  return out
    .filter((j) => j.status === "running" || (j.endedAt && now - j.endedAt < LINGER_MS))
    .sort((x, y) => x.startedAt - y.startedAt);
}
