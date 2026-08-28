import { WebSocketServer } from "ws";
import { randomUUID } from "crypto";
import http from "http";
import fs from "fs";
import path from "path";
import os from "os";

const LOCK_DIR = path.join(os.homedir(), ".claude", "ide");
const REQUEST_TIMEOUT = 10000;
// The CLI only surfaces its own allowlist of tools from an `ide` websocket, so
// Bolt's own tools are reachable only over an ordinary MCP transport. Fixed port
// because `claude mcp add` stores a literal URL; a second instance loses it.
const HTTP_PORT = Number(process.env.BOLT_MCP_HTTP_PORT) || 41777;

class McpServer {
  constructor() {
    this._wss = null;
    this._http = null;
    this._port = 0;
    this._authToken = randomUUID();
    this._lockFilePath = null;
    this._mainWindow = null;
    this._workspaceFolders = [];
    this._rendererReady = false;

    // Pending IPC requests to renderer
    this._pendingRequests = new Map();
    this._requestCounter = 0;

    // Queue MCP requests until renderer is ready
    this._pendingQueue = [];
  }

  setMainWindow(win) {
    this._mainWindow = win;
  }

  getPort() {
    return this._port;
  }

  setWorkspaceFolders(folders) {
    this._workspaceFolders = folders;
    this._rendererReady = true;
    this._writeLockFile();
    this._drainQueue();
  }

  async start() {
    this._cleanStaleLocks();

    return new Promise((resolve, reject) => {
      this._wss = new WebSocketServer({
        host: "127.0.0.1",
        port: 0,
        // The Claude Code CLI requests the "mcp" subprotocol; echo it back so
        // the handshake negotiates cleanly.
        handleProtocols: (protocols) => (protocols.has("mcp") ? "mcp" : false),
      });

      this._wss.on("listening", () => {
        this._port = this._wss.address().port;
        this._lockFilePath = path.join(LOCK_DIR, `${this._port}.lock`);
        this._writeLockFile();
        console.log(`[mcp] Server listening on ws://127.0.0.1:${this._port}`);
        this._startHttp();
        resolve();
      });

      this._wss.on("error", (err) => {
        console.error("[mcp] Server error:", err);
        reject(err);
      });

      this._wss.on("connection", (ws, req) => {
        this._handleConnection(ws, req);
      });
    });
  }

  // Streamable HTTP transport: `claude mcp add --transport http bolt http://127.0.0.1:41777/mcp`.
  // Unauthenticated by design — the websocket's token lives in a world-readable
  // lock file, so it was never a boundary against local processes; 127.0.0.1 is.
  _startHttp() {
    this._http = http.createServer((req, res) => {
      if (req.method !== "POST") {
        // Spec: 405 when the server offers no server-to-client SSE stream.
        res.writeHead(req.method === "DELETE" ? 204 : 405).end();
        return;
      }
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", async () => {
        let msg;
        try {
          msg = JSON.parse(body);
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }));
          return;
        }
        const batch = Array.isArray(msg) ? msg : [msg];
        const replies = (await Promise.all(batch.map((m) => this._dispatchJsonRpc(m)))).filter(Boolean);
        if (replies.length === 0) {
          res.writeHead(202).end();
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(Array.isArray(msg) ? replies : replies[0]));
      });
    });

    this._http.on("error", (err) => {
      console.error(`[mcp] HTTP transport unavailable on ${HTTP_PORT}:`, err.message);
      this._http = null;
    });

    this._http.listen(HTTP_PORT, "127.0.0.1", () => {
      console.log(`[mcp] Server listening on http://127.0.0.1:${HTTP_PORT}/mcp`);
    });
  }

  stop() {
    if (this._http) {
      this._http.close();
      this._http = null;
    }
    if (this._wss) {
      for (const client of this._wss.clients) {
        client.close();
      }
      this._wss.close();
      this._wss = null;
    }
    this._deleteLockFile();

    // Reject all pending renderer requests
    for (const [, { reject }] of this._pendingRequests) {
      reject(new Error("MCP server stopped"));
    }
    this._pendingRequests.clear();
  }

  // --- Lock file management ---

  _writeLockFile() {
    if (!this._port) return;
    try {
      fs.mkdirSync(LOCK_DIR, { recursive: true });
      const data = {
        pid: process.pid,
        workspaceFolders: this._workspaceFolders,
        ideName: "Bolt",
        transport: "ws",
        runningInWindows: process.platform === "win32",
        authToken: this._authToken,
      };
      const lockPath = this._lockFilePath || path.join(LOCK_DIR, `${this._port}.lock`);
      fs.writeFileSync(lockPath, JSON.stringify(data, null, 2));
    } catch (err) {
      console.error("[mcp] Failed to write lock file:", err);
    }
  }

  _deleteLockFile() {
    if (this._lockFilePath) {
      try {
        fs.unlinkSync(this._lockFilePath);
      } catch {
        // Already deleted
      }
      this._lockFilePath = null;
    }
  }

  _cleanStaleLocks() {
    try {
      fs.mkdirSync(LOCK_DIR, { recursive: true });
      const files = fs.readdirSync(LOCK_DIR);
      for (const file of files) {
        if (!file.endsWith(".lock")) continue;
        const fullPath = path.join(LOCK_DIR, file);
        try {
          const content = JSON.parse(fs.readFileSync(fullPath, "utf8"));
          if (content.pid && !this._isProcessAlive(content.pid)) {
            fs.unlinkSync(fullPath);
            console.log(`[mcp] Cleaned stale lock file: ${file}`);
          }
        } catch {
          // Corrupted lock file — remove it
          try { fs.unlinkSync(fullPath); } catch {}
        }
      }
    } catch (err) {
      console.error("[mcp] Failed to clean stale locks:", err);
    }
  }

  _isProcessAlive(pid) {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  // --- WebSocket connection handling ---

  _handleConnection(ws, req) {
    // The Claude Code CLI sends the auth token in the
    // X-Claude-Code-Ide-Authorization header; accept a ?token= query param as a
    // fallback for other clients.
    const url = new URL(req.url, `http://127.0.0.1:${this._port}`);
    const token =
      req.headers["x-claude-code-ide-authorization"] || url.searchParams.get("token");
    if (token !== this._authToken) {
      console.warn("[mcp] Connection rejected: invalid auth token");
      ws.close(4001, "Invalid auth token");
      return;
    }

    console.log("[mcp] Client connected");

    ws.on("message", (data) => {
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        console.warn("[mcp] Received invalid JSON");
        return;
      }
      this._handleMessage(ws, msg);
    });

    ws.on("close", () => {
      console.log("[mcp] Client disconnected");
    });

    ws.on("error", (err) => {
      console.error("[mcp] WebSocket error:", err.message);
    });
  }

  // --- Message routing ---

  _handleMessage(ws, msg) {
    // MCP JSON-RPC messages have jsonrpc field
    if (msg.jsonrpc === "2.0") {
      this._handleJsonRpc(ws, msg);
      return;
    }

    // Control protocol messages (direct messages from CLI)
    if (msg.type) {
      this._handleControlMessage(ws, msg);
      return;
    }

    console.warn("[mcp] Unknown message format:", msg);
  }

  // --- MCP JSON-RPC handling ---

  // Returns the response to send, or null for a notification. Shared by both transports.
  async _dispatchJsonRpc(msg) {
    const { id, method, params } = msg || {};

    // Notifications (no id) — just acknowledge, e.g. notifications/initialized
    if (id === undefined || id === null) return null;

    try {
      let result;
      switch (method) {
        case "initialize":
          result = this._handleInitialize(params);
          break;
        case "tools/list":
          result = this._handleToolsList();
          break;
        case "tools/call":
          result = await this._handleToolCall(params);
          break;
        default:
          return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
      }
      return { jsonrpc: "2.0", id, result };
    } catch (err) {
      return { jsonrpc: "2.0", id, error: { code: -32603, message: err.message || "Internal error" } };
    }
  }

  async _handleJsonRpc(ws, msg) {
    const reply = await this._dispatchJsonRpc(msg);
    if (reply) this._sendJsonRpc(ws, reply);
  }

  _handleInitialize(params) {
    // Echo the client's version — the ws IDE client speaks 2024-11-05, the HTTP
    // transport a newer one, and a mismatched echo makes strict clients bail.
    const requested = params?.protocolVersion;
    return {
      protocolVersion: typeof requested === "string" ? requested : "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "Bolt", version: "1.0.0" },
    };
  }

  _handleToolsList() {
    return {
      tools: [
        {
          name: "openFile",
          description: "Open a file in the editor, optionally selecting a range of text",
          inputSchema: {
            type: "object",
            properties: {
              filePath: { type: "string", description: "Absolute path to the file to open" },
              preview: { type: "boolean", description: "Whether to open in preview mode", default: false },
              startText: { type: "string", description: "Text to start selection at" },
              endText: { type: "string", description: "Text to end selection at" },
              selectToEndOfLine: { type: "boolean", description: "Whether to select to end of line", default: false },
              makeFrontmost: { type: "boolean", description: "Whether to bring the IDE to the front", default: true },
            },
            required: ["filePath"],
          },
        },
        {
          name: "getOpenEditors",
          description: "Get information about all currently open editor tabs",
          inputSchema: { type: "object", properties: {} },
        },
        {
          name: "getWorkspaceFolders",
          description: "Get all workspace folders currently open in the IDE",
          inputSchema: { type: "object", properties: {} },
        },
        {
          name: "getCurrentSelection",
          description: "Get the current text selection in the active editor",
          inputSchema: { type: "object", properties: {} },
        },
        {
          name: "getDiagnostics",
          description: "Get language diagnostics (errors, warnings) from open files",
          inputSchema: {
            type: "object",
            properties: {
              uri: { type: "string", description: "Optional file URI to get diagnostics for. If not provided, returns diagnostics for all files." },
            },
          },
        },
        {
          name: "saveDocument",
          description: "Save a document with unsaved changes",
          inputSchema: {
            type: "object",
            properties: {
              filePath: { type: "string", description: "Path to the file to save" },
            },
            required: ["filePath"],
          },
        },
        {
          name: "checkDocumentDirty",
          description: "Check if a document has unsaved changes",
          inputSchema: {
            type: "object",
            properties: {
              filePath: { type: "string", description: "Path to the file to check" },
            },
            required: ["filePath"],
          },
        },
        {
          name: "openDiff",
          description: "Open a diff view comparing two versions of a file",
          inputSchema: {
            type: "object",
            properties: {
              old_file_path: { type: "string", description: "Path to the original file" },
              new_file_path: { type: "string", description: "Path to the new file" },
              new_file_contents: { type: "string", description: "Contents of the new file" },
              tab_name: { type: "string", description: "Name for the diff tab" },
            },
            required: ["old_file_path", "new_file_path", "new_file_contents"],
          },
        },
        {
          name: "close_tab",
          description: "Close an editor tab by name",
          inputSchema: {
            type: "object",
            properties: {
              tab_name: { type: "string", description: "Name/path of the tab to close" },
            },
            required: ["tab_name"],
          },
        },
        {
          name: "closeAllDiffTabs",
          description: "Close all diff tabs in the editor",
          inputSchema: { type: "object", properties: {} },
        },
        {
          name: "getLatestSelection",
          description: "Get the most recent text selection, even if not in the active editor",
          inputSchema: { type: "object", properties: {} },
        },
        {
          name: "setFlow",
          description:
            "Draw what you are working on as a flow in the IDE, so the user can see the shape of it. Call this whenever you have worked out how something works or what a change involves \u2014 after orienting, after planning, after tracing a bug, after reading your way into an unfamiliar area \u2014 not only under a specific skill or command. Send the whole flow each time; it replaces whatever was there before. Steps run in array order; give a step 'next' only to fork, jump, or end a branch. Aim for 4-10 steps.\n\nWHAT A STEP IS. One meaningful unit of system behaviour \u2014 something a product manager would recognise as 'one thing the system does'. Not a prose summary, and not a raw code primitive. A step may cover several functions when they together implement one behaviour: do NOT split a step just because control passes into another function. Split when the system moves into another behaviour, rule, responsibility, state transition, or external interaction.\n\nWHO IT IS FOR. A PM should recognise the step without reading the source, but the text is written for an engineer. Someone reading the card should quickly see: how the unit is triggered, what it does, what rules it applies, what state it reads or writes, what external systems it touches, and where the implementation lives.\n\nHOW TO WRITE IT. Structured facts, not paragraphs. Put the execution fact in 'tag' where there is one, the reads/writes/calls/guards in 'facts' as short lines, and the way into the code in 'anchors'. Keep 'description' to one line, or leave it out when the facts already say it \u2014 a paragraph restating the facts is the thing to avoid.",
          inputSchema: {
            type: "object",
            properties: {
              steps: {
                type: "array",
                description: "The complete flow, in order, replacing any previous one",
                items: {
                  type: "object",
                  properties: {
                    id: {
                      type: "string",
                      description: "Short slug, unique within the flow. Only needed if another step's 'next' points here.",
                    },
                    label: {
                      type: "string",
                      description: "The behaviour, named in a few words: 'Submit pending ports', 'Resolve the session', 'Build the import graph'. Name what the system does, not the function that does it.",
                    },
                    tag: {
                      type: "string",
                      description: "How this unit runs, as a scan anchor rather than a sentence. It is drawn as a chip on the card, so keep it to a few words and do not repeat it in the prose: 'CRON \u00b7 every 6 min', 'API \u00b7 T-Mobile', 'DB \u00b7 atomic claim', 'EVENT \u00b7 port.completed', 'QUEUE \u00b7 retry worker', 'GUARD'. Omit it when nothing about the execution is worth surfacing.",
                    },
                    facts: {
                      type: "array",
                      items: { type: "string" },
                      description: "The substance of the step, as short scannable lines rather than a paragraph. Lead each with the kind of fact and a colon \u2014 the lead word is emphasised on the card, so they line up down it: 'Loads: pending T-Mobile ports, rollout state', 'Writes: port.status, submitted_at', 'Calls: T-Mobile submit endpoint', 'Guards: skips ports already claimed', 'Emits: port.submitted'. Cover what it reads or changes, the rules it applies, and the systems it touches. 2-5 lines; more than that is a second step.",
                    },
                    anchors: {
                      type: "array",
                      items: { type: "string" },
                      description: "Where an engineer enters this code \u2014 the best jump points, not every function touched. A function ('submitTMobilePorts()'), a file and line ('port_submitter.dart:182'), or the path through it ('job.json \u2192 cron.dart \u2192 port_submitter.dart'). A 'path:line' anchor opens at that line when clicked. Usually 1-3.",
                    },
                    description: {
                      type: "string",
                      description: "One line on what happens here, when the facts do not already say it. Optional, and better left out than padded \u2014 a paragraph restating the facts is exactly what this field is not for.",
                    },
                    files: {
                      type: "array",
                      items: { type: "string" },
                      description: "Files that implement this step. Absolute or repo-relative. These are the step's contents; 'anchors' is the way in.",
                    },
                    next: {
                      type: "array",
                      items: { type: "string" },
                      description: "Step ids this flows into. Omit to flow into the next step in the array; pass an empty array to end a branch.",
                    },
                  },
                  required: ["label"],
                },
              },
              cwd: {
                type: "string",
                description:
                  "Your working directory, absolute. It is how the IDE tells your session apart from every other Claude running \u2014 without it the flow can be filed under someone else's session, or refused outright.",
              },
              sessionId: {
                type: "string",
                description:
                  "The session this flow belongs to. Pass it only when you were told to, which means you are a fork drawing on behalf of the session you came from; otherwise leave it out and let cwd decide.",
              },
            },
            required: ["steps", "cwd"],
          },
        },
        {
          name: "editFlow",
          description:
            "Change part of the flow you already drew, without redrawing it. Reach for this instead of setFlow whenever the change is local \u2014 retitling a step, marking what it now writes, adding files or anchors to one, inserting a step, branching off a step, dropping one \u2014 because setFlow replaces the whole flow and the user loses the nodes they have arranged by hand. Steps carry the same fields setFlow describes: a behaviour 'label', an execution 'tag', scannable 'facts', code 'anchors', and 'files'. Send only the steps that change. An entry naming a step you already drew patches it: only the keys you send change, the rest are left alone. An entry naming an id the flow does not have inserts a new step, which needs 'after'. Step ids come from getSelectedFlow or from what you sent to setFlow; ids the flow does not have are rejected rather than guessed at, so read them back. Use setFlow when your understanding of the whole thing changed.",
          inputSchema: {
            type: "object",
            properties: {
              steps: {
                type: "array",
                description: "Only the steps that change. Applied in order.",
                items: {
                  type: "object",
                  properties: {
                    id: {
                      type: "string",
                      description:
                        "The step to change. An id already in the flow patches that step; a new id inserts a step.",
                    },
                    label: {
                      type: "string",
                      description: "New label for the step \u2014 the behaviour it names. Required when inserting.",
                    },
                    tag: {
                      type: "string",
                      description: "New execution chip: 'CRON \u00b7 every 6 min', 'API \u00b7 T-Mobile', 'GUARD'. An empty string clears it.",
                    },
                    facts: {
                      type: "array",
                      items: { type: "string" },
                      description: "Replaces the step's facts \u2014 short 'Loads:', 'Writes:', 'Calls:', 'Guards:', 'Emits:' lines. Omit to leave them alone; an empty array clears them.",
                    },
                    anchors: {
                      type: "array",
                      items: { type: "string" },
                      description: "Replaces the step's code anchors, the jump points into this unit. Omit to leave them alone; an empty array clears them.",
                    },
                    description: {
                      type: "string",
                      description: "New one-line description. An empty string clears it, which is the right move once the facts say it.",
                    },
                    files: {
                      type: "array",
                      items: { type: "string" },
                      description: "Replaces the step's files. Omit to leave them alone.",
                    },
                    next: {
                      type: "array",
                      items: { type: "string" },
                      description:
                        "Rewires the step: it flows into exactly these ids, and an empty array ends the branch. On an insert, passing 'next' is how you branch \u2014 the step you inserted after keeps everything it already pointed at. Omit it on an insert and the new step goes in series, taking over what 'after' pointed at.",
                    },
                    after: {
                      type: "string",
                      description:
                        "Insert only: the id of the step this one follows. Required for a new id, ignored when patching.",
                    },
                    remove: {
                      type: "boolean",
                      description:
                        "Delete this step. Its neighbours are wired to each other so the flow is not cut in two.",
                    },
                  },
                  required: ["id"],
                },
              },
              cwd: {
                type: "string",
                description: "Your working directory, absolute. It identifies whose flow to edit.",
              },
            },
            required: ["steps", "cwd"],
          },
        },
        {
          name: "getSelectedFlow",
          description:
            "Read your own flow as drawn in Bolt and which of its steps the user has selected on the canvas. Bolt shows the flow of whichever Claude session the user has focused, so a selection exists only while that is you. Call this whenever the user points at the diagram rather than naming a file \u2014 \"this step\", \"the selected node\", \"what I have highlighted\", \"here\" \u2014 and before answering a question that assumes you know where they are looking. Returns the whole flow in order plus the selected steps with their labels, descriptions and files.",
          inputSchema: {
            type: "object",
            properties: {
              cwd: {
                type: "string",
                description:
                  "Your working directory, absolute. It identifies your session, whose flow this returns. `onScreen` is false when the user is looking at a different session, in which case nothing is selected.",
              },
            },
            required: ["cwd"],
          },
        },
        {
          name: "showInFlow",
          description:
            "Point at your own flow in the IDE so the user can see which step you mean. Use it whenever your answer is about a specific part of the flow — \"the node that does x\", \"where that happens\", \"this is the step that breaks\" — instead of describing where to look. Step ids come from getSelectedFlow or from the flow you sent to setFlow; ids that are not in the flow are rejected, so read them back rather than guessing. Highlighting and selecting are different: highlight is you pointing, select is you moving the user's own selection. Only works while the user is looking at your session's flow.",
          inputSchema: {
            type: "object",
            properties: {
              highlight: {
                type: "array",
                items: { type: "string" },
                description:
                  "Step ids to point at. This is the usual one: it rings the steps and moves the canvas to them, and leaves the user's selection untouched. Replaces any previous highlight; send an empty array to clear it.",
              },
              select: {
                type: "array",
                items: { type: "string" },
                description:
                  "Step ids to actually select, exactly as if the user had clicked them — it replaces whatever they had selected, and getSelectedFlow will read it back. Only when they asked you to select something; to merely draw attention, use highlight.",
              },
              note: {
                type: "string",
                description:
                  "One line shown beside the highlight saying why you are pointing there. A few words: 'this is where the token is refreshed'.",
              },
              filter: {
                type: "string",
                description:
                  "Dim every step that does not match this text, the same as the user typing it into the flow's search box. Pass an empty string to clear it.",
              },
              cwd: {
                type: "string",
                description:
                  "Your working directory, absolute. It identifies whose flow to point at.",
              },
            },
            required: ["cwd"],
          },
        },
        {
          name: "setFlowStepStatus",
          description:
            "Mark where you are in your own flow while you work, so the diagram shows progress rather than going stale. Call it as you go: mark a step 'working' when you start on it and 'done' when you finish, and the user can watch the work move through the flow they are looking at. Step ids come from the flow you drew with setFlow. Unlike showInFlow this works whether or not your session is the one on screen.",
          inputSchema: {
            type: "object",
            properties: {
              steps: {
                type: "array",
                description: "Only the steps whose status changed; the rest are left alone.",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string", description: "The step's id in your flow" },
                    status: {
                      type: "string",
                      enum: ["working", "done", "none"],
                      description: "'none' clears the mark and leaves the step plain",
                    },
                  },
                  required: ["id", "status"],
                },
              },
              cwd: {
                type: "string",
                description: "Your working directory, absolute. It identifies whose flow to mark.",
              },
            },
            required: ["steps", "cwd"],
          },
        },
      ],
    };
  }

  async _handleToolCall(params) {
    const { name, arguments: args } = params;

    // getWorkspaceFolders is handled directly in main process
    if (name === "getWorkspaceFolders") {
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              this._workspaceFolders.map((f) => ({ uri: `file://${f}`, name: path.basename(f) }))
            ),
          },
        ],
      };
    }

    // All other tools go through renderer IPC
    return this._requestRenderer("mcp:tool-call", { name, arguments: args });
  }

  // --- Control protocol (direct CLI messages) ---

  _handleControlMessage(ws, msg) {
    switch (msg.type) {
      case "ping":
        this._send(ws, { type: "pong" });
        break;
      case "init":
        this._send(ws, {
          type: "init_response",
          ideName: "Bolt",
          workspaceFolders: this._workspaceFolders,
        });
        break;
      default:
        // Forward to renderer for handling
        this._requestRenderer("mcp:control", msg)
          .then((result) => this._send(ws, result))
          .catch(() => this._send(ws, { type: `${msg.type}_response`, error: "Not handled" }));
    }
  }

  // --- IPC bridge to renderer ---

  _requestRenderer(channel, data) {
    return new Promise((resolve, reject) => {
      if (!this._mainWindow || this._mainWindow.isDestroyed()) {
        reject(new Error("No renderer window"));
        return;
      }

      if (!this._rendererReady) {
        this._pendingQueue.push({ channel, data, resolve, reject });
        return;
      }

      const requestId = String(++this._requestCounter);
      const timer = setTimeout(() => {
        this._pendingRequests.delete(requestId);
        reject(new Error("Renderer request timed out"));
      }, REQUEST_TIMEOUT);

      this._pendingRequests.set(requestId, {
        resolve: (result) => {
          clearTimeout(timer);
          this._pendingRequests.delete(requestId);
          resolve(result);
        },
        reject: (err) => {
          clearTimeout(timer);
          this._pendingRequests.delete(requestId);
          reject(err);
        },
      });

      this._mainWindow.webContents.send("mcp:request", {
        requestId,
        channel,
        data,
      });
    });
  }

  handleRendererResponse(requestId, result, error) {
    const pending = this._pendingRequests.get(requestId);
    if (!pending) return;
    if (error) {
      pending.reject(new Error(error));
    } else {
      pending.resolve(result);
    }
  }

  _drainQueue() {
    const queued = this._pendingQueue.splice(0);
    for (const { channel, data, resolve, reject } of queued) {
      this._requestRenderer(channel, data).then(resolve, reject);
    }
  }

  // --- Send helpers ---

  _sendJsonRpc(ws, msg) {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  // The CLI renders whatever its ide websocket last reported as the selection, so
  // this is the only way to put the flow's node in its prompt footer. Broadcast:
  // a ws carries no session identity, and a stale indicator clears on the next one.
  broadcastSelection(params) {
    if (!this._wss) return;
    for (const client of this._wss.clients) {
      this._send(client, { jsonrpc: "2.0", method: "selection_changed", params });
    }
  }

  _send(ws, msg) {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }
}

export { McpServer };
