const { spawn } = require("child_process");

/**
 * Manages LSP server instances in the main process.
 * Each server communicates via JSON-RPC over stdio.
 */
class LspManager {
  constructor() {
    this.servers = new Map(); // serverId -> { process, buffer, seqId, pending }
    this.mainWindow = null;
  }

  setMainWindow(win) {
    this.mainWindow = win;
  }

  start(serverId, command, args, cwd) {
    if (this.servers.has(serverId)) {
      return; // Already running
    }

    const proc = spawn(command, args || [], {
      cwd: cwd || process.env.HOME,
      env: process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });

    const server = {
      process: proc,
      buffer: "",
      seqId: 0,
      pending: new Map(), // id -> { resolve, reject, timer }
    };

    proc.stdout.on("data", (chunk) => {
      server.buffer += chunk.toString();
      this._processBuffer(serverId, server);
    });

    proc.stderr.on("data", (chunk) => {
      console.error(`[LSP:${serverId}] stderr:`, chunk.toString());
    });

    proc.on("error", (err) => {
      console.error(`[LSP:${serverId}] spawn error:`, err);
      this._cleanup(serverId);
    });

    proc.on("close", (code) => {
      console.log(`[LSP:${serverId}] process exited with code ${code}`);
      this._cleanup(serverId);
    });

    this.servers.set(serverId, server);
  }

  stop(serverId) {
    const server = this.servers.get(serverId);
    if (!server) return;
    try {
      server.process.kill();
    } catch {}
    this._cleanup(serverId);
  }

  stopAll() {
    for (const id of this.servers.keys()) {
      this.stop(id);
    }
  }

  sendRequest(serverId, method, params) {
    return new Promise((resolve, reject) => {
      const server = this.servers.get(serverId);
      if (!server) {
        return reject(new Error(`LSP server ${serverId} not running`));
      }

      const id = ++server.seqId;
      const message = JSON.stringify({ jsonrpc: "2.0", id, method, params });
      const content = `Content-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`;

      const timer = setTimeout(() => {
        server.pending.delete(id);
        reject(new Error(`LSP request ${method} timed out`));
      }, 30000);

      server.pending.set(id, { resolve, reject, timer });

      try {
        server.process.stdin.write(content);
      } catch (err) {
        clearTimeout(timer);
        server.pending.delete(id);
        reject(err);
      }
    });
  }

  sendNotification(serverId, method, params) {
    const server = this.servers.get(serverId);
    if (!server) return;

    const message = JSON.stringify({ jsonrpc: "2.0", method, params });
    const content = `Content-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`;

    try {
      server.process.stdin.write(content);
    } catch {}
  }

  _processBuffer(serverId, server) {
    while (true) {
      const headerEnd = server.buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) return;

      const header = server.buffer.slice(0, headerEnd);
      const match = header.match(/Content-Length:\s*(\d+)/i);
      if (!match) {
        // Malformed header, skip to next
        server.buffer = server.buffer.slice(headerEnd + 4);
        continue;
      }

      const contentLength = parseInt(match[1], 10);
      const bodyStart = headerEnd + 4;

      if (server.buffer.length < bodyStart + contentLength) {
        return; // Not enough data yet
      }

      const body = server.buffer.slice(bodyStart, bodyStart + contentLength);
      server.buffer = server.buffer.slice(bodyStart + contentLength);

      try {
        const msg = JSON.parse(body);
        this._handleMessage(serverId, server, msg);
      } catch (err) {
        console.error(`[LSP:${serverId}] JSON parse error:`, err);
      }
    }
  }

  _handleMessage(serverId, server, msg) {
    if (msg.id !== undefined && msg.id !== null) {
      // Response to a request
      const pending = server.pending.get(msg.id);
      if (pending) {
        clearTimeout(pending.timer);
        server.pending.delete(msg.id);
        if (msg.error) {
          pending.reject(new Error(msg.error.message || "LSP error"));
        } else {
          pending.resolve(msg.result);
        }
      }
    }

    if (msg.method) {
      // Server notification or request
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        this.mainWindow.webContents.send("lsp:notification", {
          serverId,
          method: msg.method,
          params: msg.params,
        });
      }
    }
  }

  _cleanup(serverId) {
    const server = this.servers.get(serverId);
    if (server) {
      for (const [, pending] of server.pending) {
        clearTimeout(pending.timer);
        pending.reject(new Error("LSP server stopped"));
      }
      server.pending.clear();
    }
    this.servers.delete(serverId);
  }
}

module.exports = { LspManager };
