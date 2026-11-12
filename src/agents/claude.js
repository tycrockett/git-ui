import path from "path";
import os from "os";
import fs from "fs/promises";
import { transcriptFile } from "../claudeTranscript.js";

// Claude Code: recognized by its argv, read through ~/.claude.

export const id = "claude";

export const match = (args) => /(^|[\s/])claude(\s|$)/.test(args);

// The workspace label for a claude terminal is the user's last typed prompt,
// read from claude's per-project transcript at
// ~/.claude/projects/<cwd with every non-alphanumeric dashed>/<session>.jsonl.
// Newer claude writes its `last-prompt` record as a bare leafUuid pointer with
// no inline text, so rather than trust one record shape we scan for the most
// recent `user` message carrying human-typed text — version-independent, and
// it skips tool_result carriers and system/meta blocks (<command-name>, etc.).
// Cached per cwd, re-read only when the newest transcript's mtime changes.
// ponytail: reverse full-file scan on mtime change; add a tail cap only if a
// long autonomous session (last human prompt far back) measurably lags the poll.
function promptFromUserRecord(rec) {
  if (!rec || rec.isMeta) return null; // isMeta = the slash-command expansion, not the input
  const msg = rec.message;
  if (!msg || msg.role !== "user") return null;
  const c = msg.content;
  let text = null;
  if (typeof c === "string") text = c;
  else if (Array.isArray(c)) {
    if (c.some((b) => b && b.type === "tool_result")) return null;
    const block = c.find((b) => b && b.type === "text");
    if (block) text = block.text;
  }
  if (typeof text !== "string") return null;
  // A slash command is stored as <command-name>/foo</command-name>; show the
  // command (plus any args) instead of the surrounding tag soup.
  const name = text.match(/<command-name>([^<]+)<\/command-name>/);
  if (name) {
    const args = text.match(/<command-args>([^<]*)<\/command-args>/);
    return (name[1] + (args && args[1].trim() ? " " + args[1].trim() : "")).trim();
  }
  const t = text.trim();
  if (!t || t.startsWith("<") || t.startsWith("Caveat:")) return null;
  return t;
}

const claudeLabelCache = new Map(); // sessionId → { mtimeMs, label, prompt, at }
// An active session rewrites its transcript every tick, so the mtime key alone
// never hits for exactly the sessions being polled — hence a floor as well.
// ponytail: whole-file read, switch to a positional tail read if 10s feels stale.
const LABEL_MIN_INTERVAL_MS = 10_000;

// Resolved per foreground claude PID via ~/.claude/sessions/<pid>.json
// ({ pid, sessionId, cwd, status }), so two claude terminals in the same cwd never
// share a label: each claude has its own sessionId → its own transcript file.
// The same file's `status` gives `needsInput`. Values are "busy" (thinking), "idle"
// (turn finished, resting), "shell", and "waiting" (blocked on a prompt or dialog — the
// only one that means claude actually wants you). `!== "busy"` was the first cut and lit
// every open session, since a session at rest is "idle", not "waiting".
export const CLAUDE_SESSIONS_DIR = path.join(os.homedir(), ".claude", "sessions");

export async function claudeRegistry(claudePid) {
  try {
    return JSON.parse(await fs.readFile(path.join(CLAUDE_SESSIONS_DIR, `${claudePid}.json`), "utf8"));
  } catch {
    return null; // no session registry for this pid (older claude, or not claude)
  }
}

// A claude terminal's label: the AI-generated session title (the human-readable
// name claude shows in its own session list), with the last prompt appended
// when it fits — falling back to prompt-only, then null, before a title exists.
// The prompt rides alongside for the terminal's prompt card.
async function transcriptSummary(sessionId, cwd) {
  const file = transcriptFile(sessionId, cwd);
  let st;
  try { st = await fs.stat(file); } catch { return null; }
  const cached = claudeLabelCache.get(sessionId);
  if (cached && (cached.mtimeMs === st.mtimeMs || Date.now() - cached.at < LABEL_MIN_INTERVAL_MS))
    return cached;
  let title = null, prompt = null;
  try {
    const lines = (await fs.readFile(file, "utf8")).split("\n");
    for (let i = lines.length - 1; i >= 0 && !(title && prompt); i--) {
      const line = lines[i];
      if (!line) continue;
      const isTitle = !title && line.includes('"ai-title"');
      const isUser = !prompt && line.includes('"user"');
      if (!isTitle && !isUser) continue; // cheap pre-filter
      let rec;
      try { rec = JSON.parse(line); } catch { continue; }
      if (isTitle) {
        if (typeof rec.aiTitle === "string" && rec.aiTitle.trim()) title = rec.aiTitle.trim();
      } else {
        const p = promptFromUserRecord(rec);
        if (p) prompt = p;
      }
    }
  } catch {}
  const label = title ? (prompt ? `${title} · ${prompt}` : title) : prompt;
  const entry = { mtimeMs: st.mtimeMs, label, prompt, at: Date.now() };
  claudeLabelCache.set(sessionId, entry);
  return entry;
}

export async function transcriptLabel(sessionId, cwd) {
  return (await transcriptSummary(sessionId, cwd))?.label ?? null;
}

// Every prompt typed in this session, oldest first. Read only when the card asks.
export async function prompts(pid) {
  const reg = await claudeRegistry(pid);
  if (!reg || !reg.sessionId || !reg.cwd) return [];
  let lines;
  try { lines = (await fs.readFile(transcriptFile(reg.sessionId, reg.cwd), "utf8")).split("\n"); } catch { return []; }
  const out = [];
  for (const line of lines) {
    if (!line.includes('"user"')) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    const p = promptFromUserRecord(rec);
    if (p) out.push(p);
  }
  return out;
}

export async function info(pid) {
  const reg = await claudeRegistry(pid);
  if (!reg || !reg.sessionId || !reg.cwd) return null;
  // Only the label is cached — `status` lives in the registry file, which changes
  // independently of the transcript's mtime, so a cache hit still reports it fresh.
  const summary = await transcriptSummary(reg.sessionId, reg.cwd);
  return {
    label: summary?.label ?? null,
    prompt: summary?.prompt ?? null,
    needsInput: reg.status === "waiting",
    sessionId: reg.sessionId,
    resume: reg.sessionId,
  };
}
