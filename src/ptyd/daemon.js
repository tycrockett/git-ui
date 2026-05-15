#!/usr/bin/env node
/**
 * grove-ptyd — Persistent PTY daemon.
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
  process.stderr.write("Usage: grove-ptyd <socketPath> <pidFile> [nodePtyPath]\n");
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

// --- Helpers ---
let sessionCounter = 0;

function newSessionId() {
  return `pty-${Date.now()}-${++sessionCounter}`;
}

// Scrub vars that Electron/npm leak into our process from the dev launcher.
// Without this, every terminal Grove spawns inherits NODE_ENV=development and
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
  try {
    return pty.spawn(shell, [], { name: "xterm-256color", cols, rows, cwd, env });
  } catch (err) {
    throw new Error(
      `pty.spawn failed (shell=${shell}, cwd=${cwd}): ${err.message}`
    );
  }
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
    idleTimer = setTimeout(() => {
      cleanup();
      process.exit(0);
    }, IDLE_TIMEOUT);
  } else {
    idleTimer = null;
  }
}

function cleanup() {
  try { fs.unlinkSync(PID_FILE); } catch {}
  try { fs.unlinkSync(SOCKET_PATH); } catch {}
}

// --- RPC handlers ---

function handleSpawn(client, id, params) {
  const shell = params.shell || process.env.SHELL || "/bin/zsh";
  const cwd = resolveSpawnCwd(params.cwd);
  const cols = params.cols || 80;
  const rows = params.rows || 24;

  const env = buildShellEnv(params.env);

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

  ptyProc.onData((data) => {
    ring.push(data);
    broadcast(sessionId, { event: "data", sessionId, data });
  });

  ptyProc.onExit(({ exitCode, signal }) => {
    broadcast(sessionId, { event: "exit", sessionId, exitCode, signal });
    sessions.delete(sessionId);
    resetIdleTimer();
  });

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
    session.pty.kill();
    sessions.delete(params.sessionId);
    resetIdleTimer();
  }
}

function handleRespawn(client, id, params) {
  const sessionId = params.sessionId;
  const existing = sessions.get(sessionId);

  // Kill old PTY if it exists
  if (existing) {
    try { existing.pty.kill(); } catch {}
  }

  const shell = params.shell || process.env.SHELL || "/bin/zsh";
  const cwd = resolveSpawnCwd(params.cwd || (existing ? existing.cwd : null));
  const cols = params.cols || (existing ? existing.cols : 80);
  const rows = params.rows || (existing ? existing.rows : 24);

  const env = buildShellEnv(params.env);

  const ptyProc = safePtySpawn(shell, cols, rows, cwd, env);

  const ring = new RingBuffer();
  const clients = existing ? existing.clients : new Set([client]);
  clients.add(client);

  const session = { pty: ptyProc, ring, clients, cwd, pid: ptyProc.pid, cols, rows };
  sessions.set(sessionId, session);

  ptyProc.onData((data) => {
    ring.push(data);
    broadcast(sessionId, { event: "data", sessionId, data });
  });

  ptyProc.onExit(({ exitCode, signal }) => {
    broadcast(sessionId, { event: "exit", sessionId, exitCode, signal });
    sessions.delete(sessionId);
    resetIdleTimer();
  });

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

server.on("error", (err) => {
  process.stderr.write(`Daemon server error: ${err.message}\n`);
  cleanup();
  process.exit(1);
});

// --- Graceful shutdown ---

function shutdown() {
  for (const [, session] of sessions) {
    try { session.pty.kill(); } catch {}
  }
  sessions.clear();
  server.close();
  cleanup();
  process.exit(0);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
