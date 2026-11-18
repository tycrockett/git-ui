// Bolt's IDE selection for omp: the half of Claude Code's IDE integration that puts the
// file or lines you have open in Bolt into the agent's next prompt.
//
// Installed by Bolt (src/agents/omp.js installIdeExtension) into ~/.omp/agent/extensions
// and overwritten on every Bolt start: edit the source in the Bolt repo, not the copy.
//
// Bolt's terminals carry CLAUDE_CODE_SSE_PORT, the port of its IDE websocket; the token
// is in that port's lock file under ~/.claude/ide. Bolt broadcasts `selection_changed`
// there whenever the editor's file or selection moves. This keeps the latest one, shows it
// in omp's footer, and attaches it to every prompt while it stands, as Claude does.
// Outside a Bolt (or other IDE) terminal the variable is unset and this does nothing.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const LOCK_DIR = path.join(os.homedir(), ".claude", "ide");
const STATUS_KEY = "bolt-ide";
const RETRY_MS = 3000;

let started = false;
let current = null; // the last selection_changed params with a filePath, or null
let ui = null; // the main session's UI, for the footer

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function readLock(port) {
  try {
    const lock = JSON.parse(fs.readFileSync(path.join(LOCK_DIR, `${port}.lock`), "utf8"));
    return alive(lock.pid) ? { ...lock, port } : null;
  } catch {
    return null;
  }
}

// The terminal's own port first. Bolt's terminals outlive Bolt (they live in its pty
// daemon), so after a Bolt restart that port is gone and the new Bolt is found by the
// workspace this omp is running in.
function findLock(cwd) {
  const own = readLock(process.env.CLAUDE_CODE_SSE_PORT);
  if (own) return own;
  let files = [];
  try {
    files = fs.readdirSync(LOCK_DIR);
  } catch {
    return null;
  }
  for (const file of files) {
    if (!file.endsWith(".lock")) continue;
    const lock = readLock(file.slice(0, -5));
    const inside = (dir) => {
      const d = String(dir).replace(/\/+$/, "");
      return cwd === d || cwd.startsWith(`${d}/`);
    };
    if (lock?.ideName === "Bolt" && lock.workspaceFolders?.some(inside)) return lock;
  }
  return null;
}

// A real editor selection spans something; a caret, or a graph node / web element sent
// with context text, does not.
const spans = (r) => !!r && (r.start.line !== r.end.line || r.start.character !== r.end.character);

function footer(sel) {
  if (!sel) return undefined;
  if (sel.text && spans(sel.selection)) {
    const n = sel.selection.end.line - sel.selection.start.line + 1;
    return `⧉ ${n} ${n === 1 ? "line" : "lines"} selected`;
  }
  return `⧉ In ${path.isAbsolute(sel.filePath) ? path.basename(sel.filePath) : sel.filePath}`;
}

function context(sel) {
  const { filePath, selection: r, text } = sel;
  const what = text && spans(r)
    ? `The user selected lines ${r.start.line + 1} to ${r.end.line + 1} from ${filePath} in Bolt:\n${text}`
    : text
      ? `The user selected ${filePath} in Bolt:\n${text}`
      : `The user opened the file ${filePath} in Bolt.`;
  return `${what}\n\nThis may or may not be related to the current task.`;
}

const show = () => ui?.setStatus(STATUS_KEY, footer(current));

function connect(cwd) {
  const lock = findLock(cwd);
  if (!lock) return retry(cwd);
  let ws;
  try {
    ws = new WebSocket(`ws://127.0.0.1:${lock.port}/?token=${encodeURIComponent(lock.authToken)}`);
  } catch {
    return retry(cwd);
  }
  ws.addEventListener("message", (e) => {
    let msg;
    try {
      msg = JSON.parse(String(e.data));
    } catch {
      return;
    }
    if (msg?.method !== "selection_changed") return;
    current = msg.params?.filePath ? msg.params : null;
    show();
  });
  ws.addEventListener("close", () => {
    current = null;
    show();
    retry(cwd);
  });
}

function retry(cwd) {
  setTimeout(() => {
    try {
      connect(cwd);
    } catch {
      retry(cwd);
    }
  }, RETRY_MS).unref?.();
}

export default function boltIde(pi) {
  if (!process.env.CLAUDE_CODE_SSE_PORT) return;
  if (!started) {
    started = true;
    connect(process.cwd());
  }

  pi.on("session_start", (_event, ctx) => {
    if (ctx.agent?.kind !== "main") return;
    ui = ctx.ui;
    show();
  });

  pi.on("before_agent_start", (event, ctx) => {
    if (ctx.agent?.kind !== "main" || event.reason === "revive" || !current) return;
    return { message: { customType: "bolt.ide-selection", content: context(current), display: false } };
  });
}
