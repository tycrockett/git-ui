#!/usr/bin/env node
/**
 * bolt-ptyd — Persistent PTY daemon.
 *
 * Owns all PTY sessions via node-pty. Communicates with the Electron main
 * process over a Unix domain socket using a length-prefixed JSON protocol.
 *
 * Survives app restarts and macOS sleep/wake so terminal processes stay alive.
 *
 * Usage:  node daemon.js <socketPath> <pidFile> [nodePtyPath]
 */

const net = require("net");
const fs = require("fs");
const path = require("path");
const { encode, createParser } = require("./protocol");
const { RingBuffer } = require("./ringBuffer");

// --- Args ---
const SOCKET_PATH = process.argv[2];
const PID_FILE = process.argv[3];
const NODE_PTY_PATH = process.argv[4]; // optional override for node-pty resolve path

if (!SOCKET_PATH || !PID_FILE) {
  process.stderr.write("Usage: bolt-ptyd <socketPath> <pidFile> [nodePtyPath]\n");
  process.exit(1);
}

// Resolve node-pty — allow override for packaged apps
let pty;
try {
  if (NODE_PTY_PATH) {
    pty = require(NODE_PTY_PATH);
  } else {
    pty = require("node-pty");
  }
} catch (err) {
  process.stderr.write(`Failed to load node-pty: ${err.message}\n`);
  process.exit(1);
}

// --- State ---
const sessions = new Map();   // sessionId → { pty, ring, clients: Set<socket>, cwd, pid, cols, rows }
const clients = new Set();     // all connected sockets
let idleTimer = null;
const IDLE_TIMEOUT = 5 * 60 * 1000; // 5 minutes
// Backstop against runaway PTY growth. macOS caps pseudo-terminals at
// kern.tty.ptmx_max (~511 system-wide); leaked sessions exhaust that and make
// pty.spawn fail intermittently with the opaque "posix_spawnp failed".
const MAX_SESSIONS = 64;

// Every PTY we've spawned and not yet seen exit — keyed by pid so an entry
// survives even when a respawn drops it from `sessions`. This is the registry
// shutdown() and reapPty() trust: a shell can leave the session map (respawn,
// eviction) but it cannot escape cleanup. Before this existed, respawn's lost
// PTYs piled up as untracked daemon children and exhausted the pty pool.
const livePtys = new Map(); // pid → ptyProc
const KILL_GRACE_MS = 500;
// How often to reconcile livePtys against `sessions` and reap PTYs no session
// owns anymore. This is what actually makes livePtys a safety net rather than a
// passive registry: without a periodic sweep, a shell that fell out of the
// session map kept running as an untracked daemon child until shutdown, and
// they accumulated until the system pty pool was exhausted.
const ORPHAN_SWEEP_MS = 60 * 1000;

// --- Helpers ---
let sessionCounter = 0;

function newSessionId() {
  return `pty-${Date.now()}-${++sessionCounter}`;
}

// Scrub vars that Electron/npm leak into our process from the dev launcher.
// Without this, every terminal Bolt spawns inherits NODE_ENV=development and
// the npm_* lifecycle vars, which break `next build`, `pnpm`, etc. inside the shell.
function buildShellEnv(extra) {
  const cleaned = { ...process.env };
  delete cleaned.NODE_ENV;
  delete cleaned.ELECTRON_RUN_AS_NODE;
  for (const k of Object.keys(cleaned)) {
    if (k.startsWith("npm_")) delete cleaned[k];
  }
  return extra ? { ...cleaned, ...extra } : cleaned;
}

// zsh shell integration. We point ZDOTDIR at a shim dir whose .zshenv restores
// the user's real ZDOTDIR (so their normal .zprofile/.zshrc/.zlogin still run
// untouched), sources their real .zshenv, then registers a preexec hook that
// reports each command to us as an OSC 6973 sequence. xterm ignores the unknown
// OSC so nothing is drawn — we just read it off the output stream (captureCommand)
// to give plain shells a "last command" label.
// ponytail: zsh-only — bash/fish get no command label and fall back to the status word.
const ZSH_INTEGRATION_DIR = path.join(path.dirname(PID_FILE), "zsh-integration");
const ZSHENV = [
  "# Bolt shell integration (zsh). Injected via ZDOTDIR.",
  'if [[ -n "$BOLT_USER_ZDOTDIR" ]]; then ZDOTDIR="$BOLT_USER_ZDOTDIR"; else ZDOTDIR="$HOME"; fi',
  "unset BOLT_USER_ZDOTDIR",
  '[[ -f "$ZDOTDIR/.zshenv" ]] && builtin source "$ZDOTDIR/.zshenv"',
  "# A typed `open <url>` should reach the picker too; $BROWSER is injected by main.",
  "open() {",
  '  case "$1" in',
  '    http://*|https://*) if [[ -n "$BROWSER" ]]; then "$BROWSER" "$1"; return 0; fi ;;',
  "  esac",
  '  command open "$@"',
  "}",
  "_bolt_report_cmd() { builtin printf '\\e]6973;%s\\a' \"${1//$'\\n'/ }\"; }",
  "autoload -Uz add-zsh-hook 2>/dev/null",
  "if (( $+functions[add-zsh-hook] )); then add-zsh-hook preexec _bolt_report_cmd; else preexec_functions+=(_bolt_report_cmd); fi",
  "",
].join("\n");

let zshReady = false;
try {
  fs.mkdirSync(ZSH_INTEGRATION_DIR, { recursive: true });
  fs.writeFileSync(path.join(ZSH_INTEGRATION_DIR, ".zshenv"), ZSHENV, "utf8");
  zshReady = true;
} catch {}

function integrationEnv(shell, env) {
  if (!zshReady || !/(^|\/)zsh$/.test(shell || "")) return env;
  return { ...env, BOLT_USER_ZDOTDIR: env.ZDOTDIR || "", ZDOTDIR: ZSH_INTEGRATION_DIR };
}

// Pull the last command out of the raw output stream by matching the OSC our
// preexec hook emits. The sequence is small and printf'd in one write, so it
// normally arrives whole; if a marker starts without terminating in this chunk
// we hold the remainder for the next one.
// ponytail: 4KB reassembly cap; a marker prefix split across the exact chunk
// boundary is rarely dropped — fine for a label.
const OSC_CMD_PREFIX = "\x1b]6973;";
const OSC_CMD_RE = /\x1b\]6973;([^\x07\x1b]*)\x07/g;
function captureCommand(session, data) {
  let buf = data;
  if (session.oscPending) {
    buf = session.oscPending + data;
    session.oscPending = "";
  } else if (data.indexOf(OSC_CMD_PREFIX) === -1) {
    return;
  }
  OSC_CMD_RE.lastIndex = 0;
  let m, last;
  while ((m = OSC_CMD_RE.exec(buf))) last = m[1];
  if (last !== undefined) session.lastCommand = last;
  const start = buf.lastIndexOf(OSC_CMD_PREFIX);
  if (start !== -1 && buf.indexOf("\x07", start) === -1) {
    session.oscPending = buf.slice(start).slice(-4096);
  }
}

// posix_spawnp fails opaquely if cwd does not exist or is not a directory.
// Fall back to $HOME, then "/", so a stale path never blocks opening a terminal.
function resolveSpawnCwd(requested) {
  const home = process.env.HOME || "/";
  const candidates = [requested, home, "/"];
  for (const c of candidates) {
    if (!c) continue;
    try {
      if (fs.statSync(c).isDirectory()) return c;
    } catch {}
  }
  return "/";
}

function safePtySpawn(shell, cols, rows, cwd, env) {
  let proc;
  try {
    proc = pty.spawn(shell, [], { name: "xterm-256color", cols, rows, cwd, env });
  } catch (err) {
    throw new Error(
      `pty.spawn failed (shell=${shell}, cwd=${cwd}): ${err.message}`
    );
  }
  livePtys.set(proc.pid, proc);
  proc.onExit(() => livePtys.delete(proc.pid));
  return proc;
}

// Kill a PTY for good. node-pty's own kill() sends a lone SIGHUP to the shell —
// a busy shell (foreground job, dev server, `claude`) routinely ignores it and
// survives, which is how PTYs leaked. So we SIGHUP first for a clean exit, then
// escalate to SIGKILL on the process *group*: forkpty() setsid's each child, so
// pgid == pid and -pid takes down the shell and everything it launched. The
// livePtys guard skips escalation if the shell already exited, so we never
// signal a recycled pid.
function reapPty(ptyProc) {
  const pid = ptyProc.pid;
  try { ptyProc.kill(); } catch {}
  setTimeout(() => {
    if (!livePtys.has(pid)) return;
    try { process.kill(-pid, "SIGKILL"); } catch {}
    try { process.kill(pid, "SIGKILL"); } catch {}
  }, KILL_GRACE_MS);
}

function broadcast(sessionId, msg) {
  const session = sessions.get(sessionId);
  if (!session) return;
  const encoded = encode(msg);
  for (const client of session.clients) {
    if (!client.destroyed) {
      client.write(encoded);
    }
  }
}

function resetIdleTimer() {
  if (idleTimer) clearTimeout(idleTimer);
  if (sessions.size === 0 && clients.size === 0) {
    // Tear down via shutdown() so any straggler PTY in livePtys is SIGKILLed —
    // a bare exit here would orphan it to launchd.
    idleTimer = setTimeout(shutdown, IDLE_TIMEOUT);
  } else {
    idleTimer = null;
  }
}

function cleanup() {
  try { fs.unlinkSync(PID_FILE); } catch {}
  try { fs.unlinkSync(SOCKET_PATH); } catch {}
}

// Wire a PTY's data/exit streams to its session. The exit handler is guarded by
// PTY identity: a respawn replaces the session's pty under the same id, and the
// old pty's (delayed) exit must NOT evict the live replacement — that orphaned a
// running shell on every sleep/wake cycle, leaking a pseudo-terminal each time.
function wireSession(sessionId, ptyProc, ring) {
  ptyProc.onData((data) => {
    ring.push(data);
    const session = sessions.get(sessionId);
    if (session) captureCommand(session, data);
    broadcast(sessionId, { event: "data", sessionId, data });
  });

  ptyProc.onExit(({ exitCode, signal }) => {
    const current = sessions.get(sessionId);
    if (current && current.pty !== ptyProc) return;
    broadcast(sessionId, { event: "exit", sessionId, exitCode, signal });
    sessions.delete(sessionId);
    resetIdleTimer();
  });
}

// Reclaim a pseudo-terminal slot by killing the oldest session no client is
// attached to. Insertion order in the Map ≈ age, so the first detached hit is
// the stalest orphan. Never touches a session a client is actively using.
function evictOldestDetached() {
  for (const [sessionId, session] of sessions) {
    if (session.clients.size === 0) {
      reapPty(session.pty);
      sessions.delete(sessionId);
      return sessionId;
    }
  }
  return null;
}

// Reap every PTY we spawned that no live session still references. A shell can
// fall out of `sessions` (respawn replacing it, eviction, a kill that didn't
// land, a reconcile race) while its process keeps running; reapPty on removal
// is best-effort, so this is the catch-all that guarantees an orphaned shell is
// eventually killed instead of lingering as an untracked daemon child forever.
function reapOrphanedPtys() {
  if (livePtys.size === 0) return 0;
  const owned = new Set();
  for (const session of sessions.values()) owned.add(session.pty);
  let reaped = 0;
  for (const ptyProc of livePtys.values()) {
    if (owned.has(ptyProc)) continue;
    reapPty(ptyProc);
    reaped++;
  }
  return reaped;
}

// --- RPC handlers ---

function handleSpawn(client, id, params) {
  const shell = params.shell || process.env.SHELL || "/bin/zsh";
  const cwd = resolveSpawnCwd(params.cwd);
  const cols = params.cols || 80;
  const rows = params.rows || 24;

  const env = integrationEnv(shell, buildShellEnv(params.env));

  while (sessions.size >= MAX_SESSIONS && evictOldestDetached()) {}

  const sessionId = newSessionId();
  const ptyProc = safePtySpawn(shell, cols, rows, cwd, env);

  const ring = new RingBuffer();
  const session = {
    pty: ptyProc,
    ring,
    clients: new Set([client]),
    cwd,
    pid: ptyProc.pid,
    cols,
    rows,
  };
  sessions.set(sessionId, session);
  wireSession(sessionId, ptyProc, ring);

  resetIdleTimer();
  return { sessionId, pid: ptyProc.pid };
}

function handleWrite(_client, id, params) {
  const session = sessions.get(params.sessionId);
  if (session) session.pty.write(params.data);
}

function handleResize(_client, id, params) {
  const session = sessions.get(params.sessionId);
  if (session) {
    session.pty.resize(params.cols, params.rows);
    session.cols = params.cols;
    session.rows = params.rows;
  }
}

function handlePing(_client, id, params) {
  const session = sessions.get(params.sessionId);
  if (!session) return { alive: false };
  try {
    process.kill(session.pid, 0);
    return { alive: true };
  } catch {
    return { alive: false };
  }
}

function handleKill(_client, id, params) {
  const session = sessions.get(params.sessionId);
  if (session) {
    reapPty(session.pty);
    sessions.delete(params.sessionId);
    resetIdleTimer();
  }
}

function handleRespawn(client, id, params) {
  const sessionId = params.sessionId;
  const existing = sessions.get(sessionId);

  // Reap the old PTY for good before replacing it under the same id. A plain
  // kill() left survivors orphaned as untracked daemon children; reapPty
  // escalates to SIGKILL. Drop it from the map now so the spawn below can't push
  // us over MAX_SESSIONS counting a session we're replacing.
  if (existing) {
    reapPty(existing.pty);
    sessions.delete(sessionId);
  }

  while (sessions.size >= MAX_SESSIONS && evictOldestDetached()) {}

  const shell = params.shell || process.env.SHELL || "/bin/zsh";
  const cwd = resolveSpawnCwd(params.cwd || (existing ? existing.cwd : null));
  const cols = params.cols || (existing ? existing.cols : 80);
  const rows = params.rows || (existing ? existing.rows : 24);

  const env = integrationEnv(shell, buildShellEnv(params.env));

  const ptyProc = safePtySpawn(shell, cols, rows, cwd, env);

  const ring = new RingBuffer();
  const clients = existing ? existing.clients : new Set([client]);
  clients.add(client);

  const session = { pty: ptyProc, ring, clients, cwd, pid: ptyProc.pid, cols, rows };
  sessions.set(sessionId, session);
  wireSession(sessionId, ptyProc, ring);

  return { sessionId, pid: ptyProc.pid };
}

function handleList() {
  const result = [];
  for (const [sessionId, session] of sessions) {
    let alive = false;
    try {
      process.kill(session.pid, 0);
      alive = true;
    } catch {}
    result.push({
      sessionId,
      pid: session.pid,
      cwd: session.cwd,
      cols: session.cols,
      rows: session.rows,
      lastCommand: session.lastCommand || null,
      alive,
    });
  }
  return { sessions: result };
}

function handleAttach(client, id, params) {
  const session = sessions.get(params.sessionId);
  if (!session) return { error: "session not found" };

  session.clients.add(client);

  // Replay buffered output
  const replay = session.ring.getAll();
  return { sessionId: params.sessionId, replay, pid: session.pid };
}

function handleDetach(client, id, params) {
  const session = sessions.get(params.sessionId);
  if (session) {
    session.clients.delete(client);
  }
}

// Garbage-collect orphans: the renderer sends the set of sessionIds it still
// owns after restoring its session; we kill every *detached* session not in
// that set. Detached-only so a second window's live terminals are never reaped.
function handleReconcile(_client, id, params) {
  const keep = new Set(params.keep || []);
  let killed = 0;
  for (const [sessionId, session] of sessions) {
    if (keep.has(sessionId)) continue;
    if (session.clients.size > 0) continue;
    reapPty(session.pty);
    sessions.delete(sessionId);
    killed++;
  }
  // Also sweep PTYs that already fell out of the session map — reconcile only
  // sees what's still tracked, so this is the renderer's chance to reclaim true
  // orphans on every load, not just detached-but-tracked sessions.
  reapOrphanedPtys();
  resetIdleTimer();
  return { killed, remaining: sessions.size };
}

// --- Dispatch ---

const handlers = {
  spawn: handleSpawn,
  write: handleWrite,
  resize: handleResize,
  ping: handlePing,
  kill: handleKill,
  respawn: handleRespawn,
  list: handleList,
  attach: handleAttach,
  detach: handleDetach,
  reconcile: handleReconcile,
};

function handleMessage(client, msg) {
  const { id, method, params } = msg;
  const handler = handlers[method];
  if (!handler) {
    if (id != null) {
      client.write(encode({ id, error: `Unknown method: ${method}` }));
    }
    return;
  }

  try {
    const result = handler(client, id, params || {});
    if (id != null) {
      if (result && result.error) {
        client.write(encode({ id, error: result.error }));
      } else {
        client.write(encode({ id, result: result || {} }));
      }
    }
  } catch (err) {
    if (id != null) {
      client.write(encode({ id, error: err.message }));
    }
  }
}

// --- Server ---

// Clean up stale socket
try { fs.unlinkSync(SOCKET_PATH); } catch {}

const server = net.createServer((socket) => {
  clients.add(socket);
  resetIdleTimer();

  const feed = createParser((msg) => handleMessage(socket, msg));
  socket.on("data", (chunk) => feed(chunk));

  socket.on("close", () => {
    clients.delete(socket);
    // Remove this client from all session subscriber lists
    for (const session of sessions.values()) {
      session.clients.delete(socket);
    }
    resetIdleTimer();
  });

  socket.on("error", () => {
    clients.delete(socket);
    for (const session of sessions.values()) {
      session.clients.delete(socket);
    }
  });
});

server.listen(SOCKET_PATH, () => {
  // Write PID file
  fs.writeFileSync(PID_FILE, String(process.pid), "utf8");
  // Signal readiness to parent (if spawned by Electron)
  if (process.send) {
    process.send({ ready: true, pid: process.pid });
  }
  resetIdleTimer();
});

// Periodic safety net: reclaim orphaned PTYs even when no reconcile/spawn comes
// through. unref() so this timer never keeps the daemon alive past idle-shutdown.
setInterval(reapOrphanedPtys, ORPHAN_SWEEP_MS).unref();

server.on("error", (err) => {
  process.stderr.write(`Daemon server error: ${err.message}\n`);
  cleanup();
  process.exit(1);
});

// --- Graceful shutdown ---

function shutdown() {
  // SIGKILL every PTY we've ever spawned — not just the ones still in `sessions`.
  // A graceful kill here let busy shells survive and reparent to launchd, which
  // is the leak we're closing; on intentional teardown a hard kill is correct.
  // Group-kill (-pid) so each shell's children die with it.
  for (const pid of livePtys.keys()) {
    try { process.kill(-pid, "SIGKILL"); } catch {}
    try { process.kill(pid, "SIGKILL"); } catch {}
  }
  livePtys.clear();
  sessions.clear();
  try { server.close(); } catch {}
  cleanup();
  // SIGKILL is delivered synchronously, but yield a tick so the kernel reaps the
  // children before we exit — exiting mid-teardown is what wedged the old daemon
  // in "trying to exit" while still holding pty slots.
  setTimeout(() => process.exit(0), 50);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
