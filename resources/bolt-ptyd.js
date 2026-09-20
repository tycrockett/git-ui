#!/usr/bin/env node
"use strict";
var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};

// src/ptyd/protocol.js
var require_protocol = __commonJS({
  "src/ptyd/protocol.js"(exports2, module2) {
    "use strict";
    function encode2(msg) {
      const json = JSON.stringify(msg);
      const payload = Buffer.from(json, "utf8");
      const header = Buffer.alloc(4);
      header.writeUInt32BE(payload.length, 0);
      return Buffer.concat([header, payload]);
    }
    function createParser2(onMessage) {
      let buffer = Buffer.alloc(0);
      return function feed(chunk) {
        buffer = Buffer.concat([buffer, chunk]);
        while (buffer.length >= 4) {
          const len = buffer.readUInt32BE(0);
          if (buffer.length < 4 + len) break;
          const json = buffer.slice(4, 4 + len).toString("utf8");
          buffer = buffer.slice(4 + len);
          try {
            onMessage(JSON.parse(json));
          } catch {
          }
        }
      };
    }
    module2.exports = { encode: encode2, createParser: createParser2 };
  }
});

// src/ptyd/ringBuffer.js
var require_ringBuffer = __commonJS({
  "src/ptyd/ringBuffer.js"(exports2, module2) {
    "use strict";
    var DEFAULT_MAX = 5 * 1024 * 1024;
    var RingBuffer2 = class {
      constructor(maxBytes = DEFAULT_MAX) {
        this._max = maxBytes;
        this._chunks = [];
        this._totalBytes = 0;
      }
      push(data) {
        const bytes = Buffer.byteLength(data, "utf8");
        this._chunks.push(data);
        this._totalBytes += bytes;
        while (this._totalBytes > this._max && this._chunks.length > 1) {
          const removed = this._chunks.shift();
          this._totalBytes -= Buffer.byteLength(removed, "utf8");
        }
      }
      getAll() {
        return this._chunks.join("");
      }
      clear() {
        this._chunks = [];
        this._totalBytes = 0;
      }
      get byteLength() {
        return this._totalBytes;
      }
    };
    module2.exports = { RingBuffer: RingBuffer2 };
  }
});

// src/ptyd/daemon.js
var net = require("net");
var fs = require("fs");
var path = require("path");
var { encode, createParser } = require_protocol();
var { RingBuffer } = require_ringBuffer();
var SOCKET_PATH = process.argv[2];
var PID_FILE = process.argv[3];
var NODE_PTY_PATH = process.argv[4];
if (!SOCKET_PATH || !PID_FILE) {
  process.stderr.write("Usage: bolt-ptyd <socketPath> <pidFile> [nodePtyPath]\n");
  process.exit(1);
}
var pty;
try {
  if (NODE_PTY_PATH) {
    pty = require(NODE_PTY_PATH);
  } else {
    pty = require("node-pty");
  }
} catch (err) {
  process.stderr.write(`Failed to load node-pty: ${err.message}
`);
  process.exit(1);
}
var sessions = /* @__PURE__ */ new Map();
var clients = /* @__PURE__ */ new Set();
var idleTimer = null;
var IDLE_TIMEOUT = 5 * 60 * 1e3;
var MAX_SESSIONS = 64;
var livePtys = /* @__PURE__ */ new Map();
var KILL_GRACE_MS = 500;
var ORPHAN_SWEEP_MS = 60 * 1e3;
var sessionCounter = 0;
function newSessionId() {
  return `pty-${Date.now()}-${++sessionCounter}`;
}
function buildShellEnv(extra) {
  const cleaned = { ...process.env };
  delete cleaned.NODE_ENV;
  delete cleaned.ELECTRON_RUN_AS_NODE;
  for (const k of Object.keys(cleaned)) {
    if (k.startsWith("npm_")) delete cleaned[k];
  }
  return extra ? { ...cleaned, ...extra } : cleaned;
}
var ZSH_INTEGRATION_DIR = path.join(path.dirname(PID_FILE), "zsh-integration");
var ZSHENV = [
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
  `_bolt_report_cmd() { builtin printf '\\e]6973;%s\\a' "\${1//$'\\n'/ }"; }`,
  "autoload -Uz add-zsh-hook 2>/dev/null",
  "if (( $+functions[add-zsh-hook] )); then add-zsh-hook preexec _bolt_report_cmd; else preexec_functions+=(_bolt_report_cmd); fi",
  ""
].join("\n");
var zshReady = false;
try {
  fs.mkdirSync(ZSH_INTEGRATION_DIR, { recursive: true });
  fs.writeFileSync(path.join(ZSH_INTEGRATION_DIR, ".zshenv"), ZSHENV, "utf8");
  zshReady = true;
} catch {
}
function integrationEnv(shell, env) {
  if (!zshReady || !/(^|\/)zsh$/.test(shell || "")) return env;
  return { ...env, BOLT_USER_ZDOTDIR: env.ZDOTDIR || "", ZDOTDIR: ZSH_INTEGRATION_DIR };
}
var OSC_CMD_PREFIX = "\x1B]6973;";
var OSC_CMD_RE = /\x1b\]6973;([^\x07\x1b]*)\x07/g;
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
  while (m = OSC_CMD_RE.exec(buf)) last = m[1];
  if (last !== void 0) session.lastCommand = last;
  const start = buf.lastIndexOf(OSC_CMD_PREFIX);
  if (start !== -1 && buf.indexOf("\x07", start) === -1) {
    session.oscPending = buf.slice(start).slice(-4096);
  }
}
function resolveSpawnCwd(requested) {
  const home = process.env.HOME || "/";
  const candidates = [requested, home, "/"];
  for (const c of candidates) {
    if (!c) continue;
    try {
      if (fs.statSync(c).isDirectory()) return c;
    } catch {
    }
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
function reapPty(ptyProc) {
  const pid = ptyProc.pid;
  try {
    ptyProc.kill();
  } catch {
  }
  setTimeout(() => {
    if (!livePtys.has(pid)) return;
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
    }
    try {
      process.kill(pid, "SIGKILL");
    } catch {
    }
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
    idleTimer = setTimeout(shutdown, IDLE_TIMEOUT);
  } else {
    idleTimer = null;
  }
}
function cleanup() {
  try {
    fs.unlinkSync(PID_FILE);
  } catch {
  }
  try {
    fs.unlinkSync(SOCKET_PATH);
  } catch {
  }
}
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
function reapOrphanedPtys() {
  if (livePtys.size === 0) return 0;
  const owned = /* @__PURE__ */ new Set();
  for (const session of sessions.values()) owned.add(session.pty);
  let reaped = 0;
  for (const ptyProc of livePtys.values()) {
    if (owned.has(ptyProc)) continue;
    reapPty(ptyProc);
    reaped++;
  }
  return reaped;
}
function handleSpawn(client, id, params) {
  const shell = params.shell || process.env.SHELL || "/bin/zsh";
  const cwd = resolveSpawnCwd(params.cwd);
  const cols = params.cols || 80;
  const rows = params.rows || 24;
  const env = integrationEnv(shell, buildShellEnv(params.env));
  while (sessions.size >= MAX_SESSIONS && evictOldestDetached()) {
  }
  const sessionId = newSessionId();
  const ptyProc = safePtySpawn(shell, cols, rows, cwd, env);
  const ring = new RingBuffer();
  const session = {
    pty: ptyProc,
    ring,
    clients: /* @__PURE__ */ new Set([client]),
    cwd,
    pid: ptyProc.pid,
    cols,
    rows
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
  if (existing) {
    reapPty(existing.pty);
    sessions.delete(sessionId);
  }
  while (sessions.size >= MAX_SESSIONS && evictOldestDetached()) {
  }
  const shell = params.shell || process.env.SHELL || "/bin/zsh";
  const cwd = resolveSpawnCwd(params.cwd || (existing ? existing.cwd : null));
  const cols = params.cols || (existing ? existing.cols : 80);
  const rows = params.rows || (existing ? existing.rows : 24);
  const env = integrationEnv(shell, buildShellEnv(params.env));
  const ptyProc = safePtySpawn(shell, cols, rows, cwd, env);
  const ring = new RingBuffer();
  const clients2 = existing ? existing.clients : /* @__PURE__ */ new Set([client]);
  clients2.add(client);
  const session = { pty: ptyProc, ring, clients: clients2, cwd, pid: ptyProc.pid, cols, rows };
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
    } catch {
    }
    result.push({
      sessionId,
      pid: session.pid,
      cwd: session.cwd,
      cols: session.cols,
      rows: session.rows,
      lastCommand: session.lastCommand || null,
      alive
    });
  }
  return { sessions: result };
}
function handleAttach(client, id, params) {
  const session = sessions.get(params.sessionId);
  if (!session) return { error: "session not found" };
  session.clients.add(client);
  const replay = session.ring.getAll();
  return { sessionId: params.sessionId, replay, pid: session.pid };
}
function handleDetach(client, id, params) {
  const session = sessions.get(params.sessionId);
  if (session) {
    session.clients.delete(client);
  }
}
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
  reapOrphanedPtys();
  resetIdleTimer();
  return { killed, remaining: sessions.size };
}
var handlers = {
  spawn: handleSpawn,
  write: handleWrite,
  resize: handleResize,
  ping: handlePing,
  kill: handleKill,
  respawn: handleRespawn,
  list: handleList,
  attach: handleAttach,
  detach: handleDetach,
  reconcile: handleReconcile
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
try {
  fs.unlinkSync(SOCKET_PATH);
} catch {
}
var server = net.createServer((socket) => {
  clients.add(socket);
  resetIdleTimer();
  const feed = createParser((msg) => handleMessage(socket, msg));
  socket.on("data", (chunk) => feed(chunk));
  socket.on("close", () => {
    clients.delete(socket);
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
  fs.writeFileSync(PID_FILE, String(process.pid), "utf8");
  if (process.send) {
    process.send({ ready: true, pid: process.pid });
  }
  resetIdleTimer();
});
setInterval(reapOrphanedPtys, ORPHAN_SWEEP_MS).unref();
server.on("error", (err) => {
  process.stderr.write(`Daemon server error: ${err.message}
`);
  cleanup();
  process.exit(1);
});
function shutdown() {
  for (const pid of livePtys.keys()) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
    }
    try {
      process.kill(pid, "SIGKILL");
    } catch {
    }
  }
  livePtys.clear();
  sessions.clear();
  try {
    server.close();
  } catch {
  }
  cleanup();
  setTimeout(() => process.exit(0), 50);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
