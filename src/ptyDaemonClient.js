/**
 * PtyDaemonClient — Main process client for grove-ptyd.
 *
 * Manages the daemon lifecycle (spawn/connect/reconnect) and translates
 * IPC calls from the renderer into daemon RPCs over a Unix domain socket.
 */

import net from "net";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { EventEmitter } from "events";
import { encode, createParser } from "./ptyd/protocol.js";

class PtyDaemonClient extends EventEmitter {
  constructor({ socketPath, pidFile, daemonScript, nodePtyPath }) {
    super();
    this._socketPath = socketPath;
    this._pidFile = pidFile;
    this._daemonScript = daemonScript;
    this._nodePtyPath = nodePtyPath || null;
    this._socket = null;
    this._rpcId = 0;
    this._pending = new Map(); // id → { resolve, reject, timer }
    this._connected = false;
    this._connecting = false;
    this._daemonProc = null;
    this._reconnectAttempts = 0;
    this._maxReconnectAttempts = 5;
    this._freshStart = true; // kill stale daemon on first connect
  }

  // --- Public API ---

  async ensureDaemon() {
    if (this._connected) return;
    if (this._connecting) {
      // Wait for the in-progress connection
      return new Promise((resolve, reject) => {
        const check = () => {
          if (this._connected) return resolve();
          if (!this._connecting) return reject(new Error("Connection failed"));
          setTimeout(check, 100);
        };
        check();
      });
    }

    this._connecting = true;
    try {
      // On first connect, kill any stale daemon so we always run the latest code
      if (this._freshStart) {
        this._freshStart = false;
        await this._killStaleDaemon();
      }

      // Check if a daemon is already running
      const running = this._isDaemonRunning();
      if (running) {
        await this._connect();
      } else {
        await this._spawnDaemon();
        await this._connect();
      }
      this._reconnectAttempts = 0;
    } finally {
      this._connecting = false;
    }
  }

  async spawn(params) {
    await this.ensureDaemon();
    return this._rpc("spawn", params);
  }

  async write(sessionId, data) {
    if (!this._connected) return;
    // Fire-and-forget for writes (no id → no response expected)
    this._send({ method: "write", params: { sessionId, data } });
  }

  async resize(sessionId, cols, rows) {
    if (!this._connected) return;
    this._send({ method: "resize", params: { sessionId, cols, rows } });
  }

  async ping(sessionId) {
    await this.ensureDaemon();
    return this._rpc("ping", { sessionId });
  }

  async kill(sessionId) {
    if (!this._connected) return;
    return this._rpc("kill", { sessionId });
  }

  async respawn(sessionId, params) {
    await this.ensureDaemon();
    return this._rpc("respawn", { sessionId, ...params });
  }

  async list() {
    await this.ensureDaemon();
    return this._rpc("list", {});
  }

  async attach(sessionId) {
    await this.ensureDaemon();
    return this._rpc("attach", { sessionId });
  }

  async reconcile(keep) {
    if (!this._connected) return { killed: 0 };
    return this._rpc("reconcile", { keep });
  }

  async detach(sessionId) {
    if (!this._connected) return;
    this._send({ method: "detach", params: { sessionId } });
  }

  disconnect() {
    if (this._socket) {
      this._socket.destroy();
      this._socket = null;
    }
    this._connected = false;
    this._connecting = false;
    // Reject all pending RPCs
    for (const [, pending] of this._pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error("Disconnected"));
    }
    this._pending.clear();
  }

  // --- Private ---

  async _killStaleDaemon() {
    let pid;
    try {
      pid = parseInt(fs.readFileSync(this._pidFile, "utf8").trim(), 10);
    } catch {
      return; // no pid file → nothing to kill
    }
    if (isNaN(pid)) return;

    const alive = () => {
      try { process.kill(pid, 0); return true; } catch { return false; }
    };

    try { process.kill(pid, "SIGTERM"); } catch { return; /* already gone */ }

    // Wait for the old daemon to finish shutdown — it SIGKILLs its child PTYs on
    // the way out, so racing ahead and spawning a replacement is what let leaked
    // shells accumulate across restarts (and let the dying daemon's cleanup()
    // unlink the new socket). Escalate to SIGKILL if it wedged: a stuck daemon
    // keeps holding pty slots and starves the next pty.spawn (posix_spawnp).
    for (let i = 0; i < 20 && alive(); i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    if (alive()) {
      try { process.kill(pid, "SIGKILL"); } catch {}
    }

    // Clean up socket/pid so _spawnDaemon starts fresh
    try { fs.unlinkSync(this._socketPath); } catch {}
    try { fs.unlinkSync(this._pidFile); } catch {}
  }

  _isDaemonRunning() {
    try {
      const pid = parseInt(fs.readFileSync(this._pidFile, "utf8").trim(), 10);
      if (isNaN(pid)) return false;
      process.kill(pid, 0); // test if process exists
      return true;
    } catch {
      return false;
    }
  }

  _spawnDaemon() {
    return new Promise((resolve, reject) => {
      // Find system node
      const nodeBin = process.env.GROVE_NODE_PATH || "node";
      const args = [this._daemonScript, this._socketPath, this._pidFile];
      if (this._nodePtyPath) args.push(this._nodePtyPath);

      const child = spawn(nodeBin, args, {
        detached: true,
        stdio: ["ignore", "ignore", "pipe"],
        env: process.env,
      });

      this._daemonProc = child;
      child.unref();

      let stderr = "";
      child.stderr.on("data", (d) => { stderr += d.toString(); });

      // Wait for the PID file to appear (daemon is ready)
      const timeout = setTimeout(() => {
        reject(new Error(`Daemon start timeout. stderr: ${stderr}`));
      }, 10000);

      const check = setInterval(() => {
        try {
          if (fs.existsSync(this._pidFile) && fs.existsSync(this._socketPath)) {
            clearInterval(check);
            clearTimeout(timeout);
            // Small delay to let the socket fully bind
            setTimeout(resolve, 100);
          }
        } catch {}
      }, 50);

      child.on("error", (err) => {
        clearInterval(check);
        clearTimeout(timeout);
        reject(new Error(`Failed to spawn daemon: ${err.message}`));
      });

      child.on("exit", (code) => {
        if (code !== 0 && code !== null) {
          clearInterval(check);
          clearTimeout(timeout);
          reject(new Error(`Daemon exited with code ${code}. stderr: ${stderr}`));
        }
      });
    });
  }

  _connect() {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection(this._socketPath);

      const timeout = setTimeout(() => {
        socket.destroy();
        reject(new Error("Connection timeout"));
      }, 5000);

      socket.on("connect", () => {
        clearTimeout(timeout);
        this._socket = socket;
        this._connected = true;

        const feed = createParser((msg) => this._onMessage(msg));
        socket.on("data", (chunk) => feed(chunk));

        socket.on("close", () => {
          this._connected = false;
          this._socket = null;
          // Reject pending RPCs
          for (const [, pending] of this._pending) {
            clearTimeout(pending.timer);
            pending.reject(new Error("Socket closed"));
          }
          this._pending.clear();
          this.emit("disconnected");
          this._tryReconnect();
        });

        socket.on("error", () => {
          // handled by close
        });

        resolve();
      });

      socket.on("error", (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });
  }

  _tryReconnect() {
    if (this._reconnectAttempts >= this._maxReconnectAttempts) return;
    this._reconnectAttempts++;
    const delay = Math.min(1000 * Math.pow(2, this._reconnectAttempts - 1), 8000);
    setTimeout(async () => {
      try {
        await this.ensureDaemon();
        this.emit("reconnected");
      } catch {
        // Will retry via _tryReconnect chain
      }
    }, delay);
  }

  _send(msg) {
    if (this._socket && !this._socket.destroyed) {
      this._socket.write(encode(msg));
    }
  }

  _rpc(method, params, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      const id = ++this._rpcId;
      const timer = setTimeout(() => {
        this._pending.delete(id);
        reject(new Error(`RPC timeout: ${method}`));
      }, timeoutMs);

      this._pending.set(id, { resolve, reject, timer });
      this._send({ id, method, params });
    });
  }

  _onMessage(msg) {
    // Response to an RPC call
    if (msg.id != null && this._pending.has(msg.id)) {
      const { resolve, reject, timer } = this._pending.get(msg.id);
      this._pending.delete(msg.id);
      clearTimeout(timer);
      if (msg.error) {
        reject(new Error(msg.error));
      } else {
        resolve(msg.result || {});
      }
      return;
    }

    // Event from daemon
    if (msg.event === "data") {
      this.emit("data", { sessionId: msg.sessionId, data: msg.data });
    } else if (msg.event === "exit") {
      this.emit("exit", { sessionId: msg.sessionId, exitCode: msg.exitCode, signal: msg.signal });
    }
  }
}

export { PtyDaemonClient };
