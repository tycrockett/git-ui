const { spawn } = require("child_process");

/**
 * Manages Debug Adapter Protocol sessions in the main process.
 * DAP uses Content-Length framing over stdio, similar to LSP.
 */
class DapManager {
  constructor() {
    this.sessions = new Map(); // sessionId -> { process, buffer, seqCounter, pendingRequests }
    this.mainWindow = null;
  }

  setMainWindow(win) {
    this.mainWindow = win;
  }

  start(sessionId, command, args, cwd) {
    if (this.sessions.has(sessionId)) return;

    const proc = spawn(command, args || [], {
      cwd: cwd || process.env.HOME,
      env: process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });

    const session = {
      process: proc,
      buffer: "",
      seqCounter: 0,
      pendingRequests: new Map(),
    };

    proc.stdout.on("data", (chunk) => {
      session.buffer += chunk.toString();
      this._processBuffer(sessionId, session);
    });

    proc.stderr.on("data", (chunk) => {
      console.error(`[DAP:${sessionId}] stderr:`, chunk.toString());
    });

    proc.on("error", (err) => {
      console.error(`[DAP:${sessionId}] spawn error:`, err);
      this._cleanup(sessionId);
    });

    proc.on("close", (code) => {
      console.log(`[DAP:${sessionId}] process exited with code ${code}`);
      this._sendEvent(sessionId, "terminated", {});
      this._cleanup(sessionId);
    });

    this.sessions.set(sessionId, session);
  }

  stop(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    try {
      session.process.kill();
    } catch {}
    this._cleanup(sessionId);
  }

  stopAll() {
    for (const id of this.sessions.keys()) {
      this.stop(id);
    }
  }

  sendRequest(sessionId, command, args) {
    return new Promise((resolve, reject) => {
      const session = this.sessions.get(sessionId);
      if (!session) {
        return reject(new Error(`DAP session ${sessionId} not running`));
      }

      const seq = ++session.seqCounter;
      const message = JSON.stringify({
        seq,
        type: "request",
        command,
        arguments: args || {},
      });
      const content = `Content-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`;

      const timer = setTimeout(() => {
        session.pendingRequests.delete(seq);
        reject(new Error(`DAP request ${command} timed out`));
      }, 30000);

      session.pendingRequests.set(seq, { resolve, reject, timer });

      try {
        session.process.stdin.write(content);
      } catch (err) {
        clearTimeout(timer);
        session.pendingRequests.delete(seq);
        reject(err);
      }
    });
  }

  _processBuffer(sessionId, session) {
    while (true) {
      const headerEnd = session.buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) return;

      const header = session.buffer.slice(0, headerEnd);
      const match = header.match(/Content-Length:\s*(\d+)/i);
      if (!match) {
        session.buffer = session.buffer.slice(headerEnd + 4);
        continue;
      }

      const contentLength = parseInt(match[1], 10);
      const bodyStart = headerEnd + 4;

      if (session.buffer.length < bodyStart + contentLength) return;

      const body = session.buffer.slice(bodyStart, bodyStart + contentLength);
      session.buffer = session.buffer.slice(bodyStart + contentLength);

      try {
        const msg = JSON.parse(body);
        this._handleMessage(sessionId, session, msg);
      } catch (err) {
        console.error(`[DAP:${sessionId}] JSON parse error:`, err);
      }
    }
  }

  _handleMessage(sessionId, session, msg) {
    if (msg.type === "response") {
      const pending = session.pendingRequests.get(msg.request_seq);
      if (pending) {
        clearTimeout(pending.timer);
        session.pendingRequests.delete(msg.request_seq);
        if (msg.success) {
          pending.resolve(msg.body || {});
        } else {
          pending.reject(new Error(msg.message || "DAP request failed"));
        }
      }
    } else if (msg.type === "event") {
      this._sendEvent(sessionId, msg.event, msg.body || {});

      // Forward output events specially
      if (msg.event === "output") {
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
          this.mainWindow.webContents.send("dap:output", {
            sessionId,
            output: msg.body?.output || "",
            category: msg.body?.category || "console",
          });
        }
      }
    }
  }

  _sendEvent(sessionId, event, body) {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send("dap:event", { sessionId, event, body });
    }
  }

  _cleanup(sessionId) {
    const session = this.sessions.get(sessionId);
    if (session) {
      for (const [, pending] of session.pendingRequests) {
        clearTimeout(pending.timer);
        pending.reject(new Error("DAP session stopped"));
      }
      session.pendingRequests.clear();
    }
    this.sessions.delete(sessionId);
  }
}

module.exports = { DapManager };
