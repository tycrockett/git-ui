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
