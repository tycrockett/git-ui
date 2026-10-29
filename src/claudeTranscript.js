import path from "path";
import os from "os";
import fs from "fs/promises";
import { existsSync } from "fs";

const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const TASK_TOOLS = new Set(["TodoWrite", "TaskCreate", "TaskUpdate"]);
// ponytail: assumes the background task is a shell; TaskOutput on an agent still flies to Bash.
const SHELL_TOOLS = new Set(["TaskOutput", "TaskStop", "BashOutput", "KillShell"]);
const taskOf = (input) => input.task_id || input.bash_id || input.shell_id;

// What a tool reaches past its own card: a web host, the search, a skill, the user, or the task list.
function resource(name, input) {
  if (name === "WebFetch" && URL.canParse(input.url)) {
    const url = new URL(input.url);
    return { id: `web:${url.host}`, title: url.host, detail: url.pathname };
  }
  if (name === "WebSearch") return { id: "web:search", title: "Web search", detail: input.query };
  if (name === "Skill" && input.skill) return { id: `skill:${input.skill}`, title: input.skill };
  if (name === "AskUserQuestion" || name === "EnterPlanMode" || name === "ExitPlanMode") return { id: "user", title: "You" };
  if (SHELL_TOOLS.has(name)) return { id: "tool:Bash", title: "Bash" };
  if (TASK_TOOLS.has(name)) return { id: "tasks", title: "Tasks" };
  return null;
}

// What this call was for, shown wrapped on its tool card.
function summary(input) {
  const text = input.command || input.description || input.pattern || input.query || input.url || input.skill || "";
  return String(text).trim().slice(0, 400);
}

// A file path with an extension, e.g. src/a.ts, ./x.md, /abs/y.json.
const FILE = /^(?:~|\.{1,2})?\/?[\w@.+-]+(?:\/[\w@.+-]+)*\.[A-Za-z0-9]{1,8}$/;
const HEREDOC = /<<-?\s*(['"]?)(\w+)\1[^\n]*\n([\s\S]*?)\n\s*\2\s*(?=\n|$)/g;
const unquote = (t) => t.replace(/^['"]|['"]$/g, "");

// Files a shell command writes, best guess: redirects, tee, sed -i, and Python here-docs that open a file for writing.
// ponytail: regex heuristics; misses cd-relative paths, mv/cp targets and writes from scripts it can't see.
export function shellWrites(command, cwd) {
  const bodies = [];
  const shell = String(command || "").replace(HEREDOC, (_m, _q, _tag, body) => {
    bodies.push(body);
    return "\n";
  });
  const found = new Set();
  const add = (raw) => {
    const p = unquote(raw);
    if (!FILE.test(p) || p.startsWith("/dev/")) return;
    const abs = p.startsWith("~/") ? path.join(os.homedir(), p.slice(2)) : path.resolve(cwd || "/", p);
    found.add(abs);
  };
  for (const m of shell.matchAll(/(?:^|[^<>&\d-])>>?\s*("[^"]+"|'[^']+'|[^\s|;&)<>]+)/g)) add(m[1]);
  for (const m of shell.matchAll(/\btee\s+(?:-a\s+)?("[^"]+"|'[^']+'|[^\s|;&]+)/g)) add(m[1]);
  for (const m of shell.matchAll(/\bsed\s+(?:-[a-zA-Z]*\s+)*-i\b[^|;&\n]*/g)) {
    for (const t of m[0].match(/'[^']*'|"[^"]*"|\S+/g).slice(1)) if (!/^['"]/.test(t) && !t.startsWith("-")) add(t);
  }
  if (/\bpython3?\b/.test(shell)) {
    for (const body of bodies) {
      if (!/open\([^)]*,\s*['"][wa]/.test(body)) continue;
      // Only paths that are assigned or passed first to a call (p = "...", edit("...", open("...")), not text inside the edit.
      for (const m of body.matchAll(/(?:^|[^=!<>])=\s*["']([^"'\s]+)["']|\b\w+\(\s*["']([^"'\s]+)["']/gm)) add(m[1] ?? m[2]);
    }
  }
  return [...found];
}

const SEP = new Set(["&&", "||", ";", "|", "&"]);
const WRAPPERS = new Set(["sudo", "time", "npx", "env", "exec", "command", "nohup"]);

// The program a shell command runs, past cd, VAR=value and wrappers like npx: "cd x && FOO=1 npx tsc" is tsc.
export function shellProgram(command) {
  for (const part of String(command || "").replace(HEREDOC, "\n").split(/&&|\|\||;|\n/)) {
    const toks = part.trim().replace(/^\(+/, "").match(/'[^']*'|"[^"]*"|\S+/g) || [];
    let i = 0;
    while (i < toks.length && (/^\w+=/.test(toks[i]) || WRAPPERS.has(toks[i]) || (i > 0 && toks[i].startsWith("-")))) i++;
    const program = toks[i] && path.basename(unquote(toks[i]).replace(/\)+$/, ""));
    if (program && program !== "cd" && program !== "pushd") return program;
  }
  return null;
}

// Every existing file or folder a shell command names, cd included; later parts resolve against the cd'd folder.
// ponytail: existence is checked when the record is read, so paths deleted since (or another machine's) don't show.
export function shellPaths(command, cwd) {
  const shell = String(command || "").replace(HEREDOC, "\n");
  const writes = new Set(shellWrites(command, cwd));
  const found = new Set();
  let dir = cwd || "/";
  let first = true;
  let cd = false;
  let skip = false;
  const resolve = (p) => (p === "~" ? os.homedir() : p.startsWith("~/") ? path.join(os.homedir(), p.slice(2)) : path.resolve(dir, p));
  for (const line of shell.split("\n")) {
    first = true;
    for (let tok of line.match(/\d*[<>]&\d+|&>>?|'[^']*'|"[^"]*"|[^\s;|&]+|[;|&]+/g) || []) {
      if (/^\d*[<>]&\d+$/.test(tok)) continue;
      if (SEP.has(tok) || /^[;|&]+$/.test(tok)) {
        first = true;
        cd = false;
        continue;
      }
      if (skip) {
        skip = false;
        continue;
      }
      if (/^(?:\d*|&)>>?$/.test(tok)) {
        skip = true;
        continue;
      }
      if (/^\d*>/.test(tok) || tok === "<") continue;
      tok = unquote(tok.replace(/^</, ""));
      if (first && /^\w+=/.test(tok)) continue;
      if (first) {
        first = false;
        cd = tok === "cd" || tok === "pushd";
        if (!tok.includes("/")) continue;
      }
      if (!tok || tok.startsWith("-") || /[$*?{}`]/.test(tok)) continue;
      const abs = resolve(tok);
      if (abs === "/" || abs === dir || abs.startsWith("/dev/") || writes.has(abs) || !existsSync(abs)) continue;
      found.add(abs);
      if (cd) {
        dir = abs;
        cd = false;
      }
    }
  }
  return [...found];
}

export function transcriptFile(sessionId, cwd) {
  return path.join(os.homedir(), ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${sessionId}.jsonl`);
}

// `from` is "main" for the session itself, else the toolUseId of the Agent call that spawned it.
// Each event carries `at`, the record's own time, so a replayed card shows how long ago it really happened.
export function transcriptEvents(rec, from) {
  const at = Date.parse(rec?.timestamp);
  const events = recordEvents(rec, from);
  return Number.isNaN(at) ? events : events.map((e) => ({ ...e, at }));
}

function recordEvents(rec, from) {
  const events = toolEvents(rec, from);
  // A shell command gets a write per file it writes, then a read per other file or folder it names, after its own tool event.
  for (const b of rec?.type === "assistant" ? rec.message?.content || [] : []) {
    if (b?.type !== "tool_use" || b.name !== "Bash" || b.input?.run_in_background) continue;
    for (const file of shellWrites(b.input?.command, rec.cwd)) events.push({ type: "write", from, id: b.id, tool: "Bash", file, shell: true });
    for (const file of shellPaths(b.input?.command, rec.cwd)) events.push({ type: "read", from, id: b.id, tool: "Bash", file, shell: true });
  }
  // A search rides on its tool card like a shell path, flying on to the folder or file it searched.
  for (const b of rec?.type === "assistant" ? rec.message?.content || [] : []) {
    if (b?.type !== "tool_use" || (b.name !== "Grep" && b.name !== "Glob")) continue;
    const where = b.input?.path || rec.cwd;
    if (!where) continue;
    const file = path.resolve(rec.cwd || "/", where);
    if (existsSync(file)) events.push({ type: "read", from, id: b.id, tool: b.name, file, shell: true });
  }
  return events;
}

function noteEvents(note, from) {
  const finished = note.match(/<tool-use-id>([^<]+)<\/tool-use-id>/);
  if (finished) return [{ type: "done", from: finished[1] }];
  // A Monitor's events name only its task id.
  const event = note.match(/<task-id>([^<]+)<\/task-id>[\s\S]*?<event>([\s\S]*?)<\/event>/);
  if (event) return [{ type: "note", from, task: event[1], text: event[2].trim().slice(-300) }];
  // A notice with a status (a resumed session's orphan sweep, say) ends every task it names.
  if (note.includes("<status>"))
    return [...note.matchAll(/<task-id>([^<]+)<\/task-id>/g)]
      .filter((m) => !m[1].startsWith("__orphan_summary__"))
      .map((m) => ({ type: "stop", from, task: m[1] }));
  return [];
}

// What the session talks to besides its tools: hooks, memory files, the IDE and the model.
function chipEvents(a, from) {
  const chip = (kind, title, detail) => ({ type: "chip", from, kind, title, ...(detail && { detail }) });
  if (a?.type?.startsWith("hook_") && a.hookName) return [chip("hook", a.hookName, a.type.slice(5))];
  if (a?.type === "instructions") return (a.files || []).filter((f) => f?.path).map((f) => chip("memory", path.basename(f.path), f.path));
  if (a?.type === "nested_memory" && a.path) return [chip("memory", path.basename(a.path), a.path)];
  if (a?.type === "selected_lines_in_ide" && a.filename) return [chip("ide", path.basename(a.filename), `${a.filename}:${a.lineStart}-${a.lineEnd}`)];
  if (a?.type === "model" && a.identity?.marketingName) return [chip("model", a.identity.marketingName, a.identity.modelId)];
  return [];
}

function toolEvents(rec, from) {
  const msg = rec?.message;
  if (rec?.type === "user") {
    const content = Array.isArray(msg?.content) ? msg.content : [];
    const results = content.filter((b) => b?.type === "tool_result" && b.tool_use_id);
    // Monitor's result names its task as taskId.
    const task = rec.toolUseResult?.backgroundTaskId ?? rec.toolUseResult?.taskId;
    if (results.length) return results.map((b) => ({ type: "result", from, id: b.tool_use_id, ...(task && { task }), ...(b.is_error && { error: true }) }));
    // A background task's finish arrives as a user message naming the call that started it.
    const note = typeof msg?.content === "string" && msg.content.startsWith("<task-notification>") ? msg.content : "";
    if (note) return noteEvents(note, from);
    // A typed prompt or an "[Request interrupted by user]" starts a new turn, so nothing from the last one is still running.
    return typeof msg?.content === "string" || content.some((b) => b?.type === "text") ? [{ type: "turn", from }] : [];
  }
  // A notification that lands mid-turn is logged only as a queued_command attachment.
  if (rec?.type === "attachment") {
    const prompt = rec.attachment?.type === "queued_command" ? rec.attachment.prompt : "";
    return typeof prompt === "string" && prompt.startsWith("<task-notification>") ? noteEvents(prompt, from) : chipEvents(rec.attachment, from);
  }
  if (rec?.type === "pr-link" && rec.prUrl) return [{ type: "chip", from, kind: "pr", title: `#${rec.prNumber}`, detail: rec.prRepository, url: rec.prUrl }];
  if (rec?.type === "cost-state" && typeof rec.totalCostUSD === "number") return [{ type: "chip", from, kind: "cost", title: `$${rec.totalCostUSD.toFixed(2)}` }];
  if (rec?.type !== "assistant") return [];
  const out = [];
  let calls = 0;
  for (const b of msg?.content || []) {
    // Only the tail travels: a final report can run to many KB and the card shows two lines.
    if (b?.type === "text" && b.text?.trim()) out.push({ type: "say", from, text: b.text.trim().slice(-300) });
    if (b?.type !== "tool_use") continue;
    calls++;
    const input = b.input || {};
    if (b.name === "Agent" || b.name === "Task")
      out.push({ type: "spawn", from, id: b.id, title: input.description || "agent", kind: input.subagent_type || "agent", name: input.name });
    else if ((b.name === "Bash" && input.run_in_background) || b.name === "Monitor") {
      const kind = b.name === "Monitor" ? "monitor" : "shell";
      out.push({ type: "task", from, id: b.id, title: input.description || shellProgram(input.command) || kind, kind, detail: summary(input) });
    } else if (SHELL_TOOLS.has(b.name) && taskOf(input)) {
      out.push({ type: "message", from, id: b.id, to: String(taskOf(input)) });
      // A Monitor never sends a finish of its own, so stopping it is its end.
      if (b.name === "TaskStop" || b.name === "KillShell") out.push({ type: "stop", from, task: String(taskOf(input)) });
    }
    else if (b.name === "Read" && input.file_path) out.push({ type: "read", from, id: b.id, tool: b.name, file: input.file_path });
    else if (b.name === "LSP" && input.filePath)
      out.push({ type: "read", from, id: b.id, tool: b.name, file: path.resolve(rec.cwd || "/", input.filePath) });
    else if (WRITE_TOOLS.has(b.name) && (input.file_path || input.notebook_path))
      out.push({ type: "write", from, id: b.id, tool: b.name, file: input.file_path || input.notebook_path });
    else if (b.name === "SendMessage" && input.to) out.push({ type: "message", from, id: b.id, to: String(input.to) });
    else if (b.name?.startsWith("mcp__")) {
      const [, server, ...tool] = b.name.split("__");
      out.push({ type: "mcp", from, id: b.id, server, tool: tool.join("__") });
    }
    else {
      const reach = resource(b.name, input);
      const program = b.name === "Bash" ? shellProgram(input.command) : null;
      out.push({ type: "tool", from, id: b.id, name: b.name, detail: summary(input), ...(program && { program }), ...(reach && { resource: reach }) });
    }
  }
  if (from !== "main" && msg?.stop_reason === "end_turn" && calls === 0) out.push({ type: "done", from });
  return out;
}

// The session's own records can carry a subagent's branch, so its branch comes from HEAD itself.
async function headBranch(cwd) {
  let dir = cwd;
  while (!existsSync(path.join(dir, ".git"))) {
    if (dir === path.dirname(dir)) return;
    dir = path.dirname(dir);
  }
  let git = path.join(dir, ".git");
  try {
    // A worktree's .git is a file naming its own git dir.
    const link = (await fs.readFile(git, "utf8").catch(() => "")).match(/^gitdir: (.+)$/m);
    if (link) git = path.resolve(dir, link[1].trim());
    return (await fs.readFile(path.join(git, "HEAD"), "utf8")).match(/^ref: refs\/heads\/(.+)$/m)?.[1];
  } catch {}
}

// Replays the session from the start, then streams new lines from it and from every subagent file.
// ponytail: 400ms poll (a stat per file), switch to fs.watch if latency matters.
export function tailTranscript(file, emit) {
  const subDir = path.join(file.slice(0, -".jsonl".length), "subagents");
  const tails = new Map([[file, { offset: 0, rest: Buffer.alloc(0), from: "main" }]]);
  let running = false;
  let stopped = false;
  let replay = true;
  let baseCwd;

  const read = async (p, t) => {
    let fh;
    try { fh = await fs.open(p, "r"); } catch { return []; }
    try {
      const { size } = await fh.stat();
      if (size < t.offset) Object.assign(t, { offset: 0, rest: Buffer.alloc(0) });
      if (size === t.offset) return [];
      const buf = Buffer.alloc(size - t.offset);
      await fh.read(buf, 0, buf.length, t.offset);
      t.offset = size;
      const all = Buffer.concat([t.rest, buf]);
      // Split on the byte, not the string, so a multi-byte char cut by the read survives.
      const end = all.lastIndexOf(0x0a);
      t.rest = all.subarray(end + 1);
      const events = [];
      for (const line of all.subarray(0, end + 1).toString("utf8").split("\n")) {
        if (!line) continue;
        try {
          const rec = JSON.parse(line);
          events.push(...transcriptEvents(rec, t.from));
          if (!rec.cwd) continue;
          if (t.from === "main") {
            baseCwd ??= rec.cwd;
            t.cwd = rec.cwd;
            continue;
          }
          // A subagent only counts as on a branch of its own once it works in another folder.
          if (!rec.gitBranch || rec.gitBranch === "HEAD") continue;
          const where = `${rec.cwd}\0${rec.gitBranch}`;
          if (where === t.where) continue;
          t.where = where;
          const at = Date.parse(rec.timestamp);
          if (rec.cwd !== baseCwd) events.push({ type: "branch", from: t.from, cwd: rec.cwd, branch: rec.gitBranch, ...(!Number.isNaN(at) && { at }) });
        } catch {}
      }
      return events;
    } finally {
      await fh.close();
    }
  };

  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      const main = tails.get(file);
      const events = await read(file, main);
      const branch = main.cwd && (await headBranch(main.cwd));
      if (branch && branch !== main.branch) {
        main.branch = branch;
        events.push({ type: "branch", from: "main", cwd: main.cwd, branch });
      }
      let names = [];
      try { names = await fs.readdir(subDir); } catch {}
      for (const n of names.filter((n) => n.endsWith(".jsonl")).sort()) {
        const p = path.join(subDir, n);
        if (!tails.has(p)) {
          let meta;
          try { meta = JSON.parse(await fs.readFile(p.replace(/\.jsonl$/, ".meta.json"), "utf8")); } catch { continue; }
          if (!meta?.toolUseId) continue;
          tails.set(p, { offset: 0, rest: Buffer.alloc(0), from: meta.toolUseId });
        }
        events.push(...(await read(p, tails.get(p))));
      }
      if (events.length && !stopped) emit(events, replay);
      replay = false;
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), 400);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
