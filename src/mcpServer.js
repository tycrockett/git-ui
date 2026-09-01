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
            "Draw what you are working on as a flow in the IDE, so the user can see the shape of it. Draw when the user asks for a flow, or when this session has no flow yet. Otherwise leave the flow standing: reading more code, tracing something, planning, or answering a question is not a reason to redraw, and understanding the thing better than you did an hour ago is not one either. A question about a step is a question \u2014 answer it, and call showInFlow to point at the step you mean rather than redrawing the flow around it. Once a flow exists, changing part of it is editFlow; setFlow replaces the whole flow and throws away the steps the user has sketched but not yet submitted, so it is right only when the whole shape turned out to be wrong. Send the whole flow each time; it replaces whatever was there before. Steps run in array order; give a step 'next' only to fork, jump, or end a branch. Aim for 4-10 steps.\n\nWHAT THE GRAPH IS. A map of the code, not documentation of it and not a call graph. The titles are behaviour a product manager would recognise; the text inside a node grounds that behaviour in the code that decides it, so an engineer knows where to start. Do not reproduce the source inside a node.\n\nWHAT A NODE IS. The smallest meaningful unit of behaviour needed to understand the flow: one thing the system does, decides, changes, waits for, sends, receives, or coordinates. It may be one function, several working together, a cron job, a business rule, a guard, a DB operation, an API interaction, an event-driven process, a state transition, a retry or recovery path, or a manual step outside the code. Do NOT open a new node every time the code calls another function. Split when the system moves into another responsibility, decision, state transition, external interaction, or independently understandable unit.\n\nGROUND IT IN IDENTIFIERS. Use the real names from the code whenever they decide what happens next, in backticks: condition variables, enum and status values, important fields, function names, events, queue and job names, API operations, database state, returned values. 'Branches on `order_status`: `COMPLETE` activates the carrier line, `FAILED` releases the claimed SIM' \u2014 never 'checks whether the order succeeded and takes the appropriate action'. The first lets a reader connect the diagram to the code; the second sends them back to grep. The identifiers that explain a branch are the ones to keep.\n\nBRANCHING NODES. When a node has more than one outgoing edge, the condition that selects the edge is the most important thing on the card. Name the expression evaluated, the values that matter, and the behaviour each one selects: '`apiOwned === true` reuses the existing carrier line; `apiOwned === false` claims a SIM from the pool'. From three values up, or where the values are themselves the point, use the mapping form \u2014 a lead line, then one line per value:\nBranches on `port_order_outcome`:\n- `success` \u2192 commit the claim\n- `failure` \u2192 roll it back\n- `unknown` \u2192 leave the line held\nNothing unrelated belongs in a branching node.\n\nSCOPE. A node explains three things and nothing else: what this step does, the code fact that controls its behaviour, and why the flow leaves through the edges it leaves through. If the function holds twelve interesting details and two of them affect the surrounding flow, describe those two. Do not summarise the whole function, and do not try to keep every fact you turned up while reading it. Ask what someone needs to know to understand why the graph enters this node and why it leaves through these edges \u2014 not what the function does in its entirety.\n\nTITLES NAME THEIR SUBJECT. The title carries the system behaviour, normally 2-6 words, and the body grounds it in code: 'Decide whether a held line is spent', not 'Check findHeldCarrierLineForMobileLine()'. Name the thing acted on, never a bare mechanism verb: 'Tick', 'Fail', 'Swallow', 'Drop', 'Overwrite', 'Loop', 'Process', 'Handle', 'Execute', 'Reject'. 'Reject Invalid Member Mutation', not 'Reject'. 'Replace Cached GraphQL Schema', not 'Overwrite'. 'Save Pending Carrier Lines', not 'Loop'. Never make the reader infer the subject.\n\nFAILURE MECHANICS ARE NOT NODES. A catch, a null return, a filter or an overwrite is not a node on its own. Collapse the mechanics into the consequence they produce: 'Subschema Unavailable' -> 'Exclude Failed Subschema' -> 'Replace Combined Schema' -> 'Requests Lose Those Fields', never 'Fail' -> 'Swallow' -> 'Drop' -> 'Overwrite' -> 'Reject'. The mechanics belong in the summary or in 'facts'.\n\nONE FLOW, ONE MENTAL MODEL. Two unrelated code paths are not one vertical narrative because the same investigation turned up both. Draw the one the user is working on \u2014 Bolt keeps one flow per session, so a second mental model wired onto the end of the first is theirs to untangle.\n\nTHE CARD. A node card holds a title, up to 3 tags, a short summary, 0-2 highlights, and up to 2 code anchors. That is the whole visible node. Plain language for the behaviour, exact names for the code, and nobody should have to read a paragraph.\n\nREFERENCES. File names, line numbers and secondary function names belong in 'anchors' and 'files', which the card already draws. Do not spend a sentence of prose saying where something lives when the reference says it.\n\nDENSITY AND BUDGET, and do not exceed it just because more is true. Title 8 words. Tags 3. Summary 35 words. Highlights 2. Anchors 2. A summary is 1-3 short sentences; a branch mapping's lines are part of it and count against its words. Total prose 45 words, excluding title, tags and anchors. Add nothing beyond the mapping unless it explains another outgoing edge. The source is still there for the rest.\n\nDO NOT REPEAT THE GRAPH. The connectors already say sequence and branching. Never write 'then it calls', 'next', 'after that', or 'if successful it moves on'. What a connector cannot say is the condition that chose it, which is the one thing a branching node must.\n\nFACT VS INFERENCE. The code is the source of truth; do not invent business intent. State what the code establishes. If a likely purpose is worth saying but is not established, prefix that highlight with 'Likely:' \u2014 it is then drawn as a guess. Never present inferred intent as confirmed.\n\nDETAIL GOES IN 'facts'. Full reads and writes, every guard, SQL conditions, exceptions, emitted events, counters, exact state mutations, secondary files: put them in 'facts', which is kept but never drawn on the card. Anything that does not earn a place on the card belongs there rather than nowhere. Detail that explains an outgoing edge is not detail \u2014 that goes in the summary.\n\nEVERY SENTENCE JUSTIFIES ITSELF. A sentence stays only if it says what this node represents, why it exists, or why the flow goes to the next one. If it does none of the three, cut it.\n\nTHE TITLES ARE THE FLOW. Before you send, hide every summary, tag and anchor and read the titles in order: they alone must explain the behaviour to a technically literate product manager. If they do not, fix the titles, not the summaries. Then per node: can someone scan it in 3-5 seconds and know what part of the system it is, and can an engineer tell where to start looking? If not, remove detail until both are true.",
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
                      description: "Short slug, unique within the flow. Give every step one, not just the ones another step's 'next' points at: a step without an id is keyed by its position in the array, so a later redraw that inserts or reorders a step hands the positions the user arranged by hand to the wrong nodes.",
                    },
                    label: {
                      type: "string",
                      description: "TITLE. The system behaviour this step carries, normally 2-6 words, max 8 words, active and concrete: 'Decide whether a held line is spent', not 'Check findHeldCarrierLineForMobileLine()' \u2014 the body is where the identifiers go. 'Claim a SIM from the pool', 'Submit pending T-Mobile ports', 'Keep the SIM claimed after failure'. Name the thing acted on, never a bare mechanism verb: 'Reject Invalid Member Mutation', not 'Reject'; 'Replace Cached GraphQL Schema', not 'Overwrite'. Not the function that does it either: never 'Call claimCarrierLine', 'Execute conditional', 'Run database query'. An implementation-only title is right only when the implementation is itself the meaningful concept.",
                    },
                    tags: {
                      type: "array",
                      items: { type: "string" },
                      description: "TYPE / CONTEXT TAGS, up to 3, drawn as chips. Scan anchors, not a taxonomy: 'CRON \u00b7 EVERY 6 MIN', 'DB \u00b7 ATOMIC CLAIM', 'API \u00b7 T-MOBILE', 'EVENT \u00b7 PORT COMPLETED', 'QUEUE \u00b7 RETRY', 'GUARD', 'FAILURE', 'RECOVERY', 'STATE CHANGE', 'CACHE', 'LOOP', 'ROOT CAUSE', 'REGRESSION', 'UNVERIFIED'. Surface the execution mechanism here when it materially explains the behaviour \u2014 never bury it in prose as 'this happens to be executed by a cron job'. A tag never substitutes for a meaningful title. Omit them when they add nothing.",
                    },
                    summary: {
                      type: "string",
                      description: "SUMMARY. What this unit does in the system and the code fact that controls it: at most 3 short sentences and 35 words. Lead with the behaviour, then the identifier that decides it, in backticks \u2014 'Claims the oldest available SIM matching the port's BAN and SOC. `FOR UPDATE SKIP LOCKED` is what keeps two runs off the same row.' Do not restate the title as a sentence and do not narrate the implementation line by line. A branching step may use the mapping form instead: a lead line naming the expression, then one '- `value` \u2192 behaviour' line per outgoing edge. Line breaks are kept, so the mapping is drawn as rows.",
                    },
                    highlights: {
                      type: "array",
                      items: { type: "string" },
                      description: "0-2 things that are materially important and not obvious from the summary: a rule that changes what this unit does, or the condition behind another outgoing edge. 'SKIP LOCKED prevents concurrent claims.' 'The SIM stays claimed until the number actually ports.' 'Existing carrier orders are reused instead of resubmitted.' NOT a checklist of every read, write, guard, branch, exception, query condition, return value, emitted event or counter \u2014 those go in 'facts'. Include one only if it changes how someone understands or modifies this unit, or explains where an edge goes. Prefix an inferred reason with 'Likely:' so it is drawn as a guess.",
                    },
                    anchors: {
                      type: "array",
                      items: { type: "string" },
                      description: "Up to 2 code references, the best engineer jump points: a symbol, job or event name ('submitTMobilePorts()', 'claimCarrierLine()'), or the most relevant file and line ('cron.dart:62', 'db.dart:613'). A compact path is fine when it helps: 'job.json \u2192 cron.dart \u2192 port_submitter.dart'. A 'path:line' anchor opens at that line when clicked. Do not list every file or function the behaviour touches.",
                    },
                    files: {
                      type: "array",
                      items: { type: "string" },
                      description: "Files that implement this step. Absolute or repo-relative. These are what the step is made of; 'anchors' is where to start reading.",
                    },
                    facts: {
                      type: "array",
                      items: { type: "string" },
                      description: "The detail layer, kept with the step but never drawn on the card, so length here is not the enemy. Full reads and writes, every guard, SQL conditions, exceptions, emitted events, counters, exact state mutations, secondary files. Lead each line with the kind of fact and a colon \u2014 'Loads: pending ports, rollout state', 'Writes: port.status, submitted_at', 'Guards: FOR UPDATE SKIP LOCKED', 'Emits: port.submitted' \u2014 and the lead is emphasised where it is shown. Detail that explains an outgoing edge is not detail: that belongs in the summary.",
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
            "Change part of the flow you already drew, without redrawing it. Reach for this instead of setFlow whenever the change is local \u2014 retitling a step, adding a tag or a highlight, adding files or anchors, inserting a step, branching off one, dropping one \u2014 because setFlow replaces the whole flow and the user loses the nodes they have arranged by hand. Steps carry the same fields setFlow describes, under the same budget: an 8-word 'label', up to 3 'tags', a 35-word 'summary', at most 2 'highlights', at most 2 'anchors', plus 'files' and the off-card 'facts'. The same prose rules hold: the title is the behaviour, the summary grounds it in the identifiers that decide it, in backticks, and a step with more than one outgoing edge leads with the condition that selects them. Send only the steps that change. An entry naming a step you already drew patches it: only the keys you send change, the rest are left alone. An entry naming an id the flow does not have inserts a new step, which needs 'after'. Step ids come from getSelectedFlow or from what you sent to setFlow; ids the flow does not have are rejected rather than guessed at, so read them back. Use setFlow when your understanding of the whole thing changed.",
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
                      description: "New title for the step \u2014 the behaviour it names and the thing it acts on, normally 2-6 words, max 8 words, active and concrete. Never a bare mechanism verb: 'Reject Invalid Member Mutation', not 'Reject'. Required when inserting.",
                    },
                    tags: {
                      type: "array",
                      items: { type: "string" },
                      description: "Replaces the step's tags, up to 3 scan chips: 'CRON \u00b7 EVERY 6 MIN', 'DB \u00b7 ATOMIC CLAIM', 'GUARD'. Omit to leave them alone; an empty array clears them.",
                    },
                    summary: {
                      type: "string",
                      description: "New summary: what the unit does in the system and the code fact that controls it, at most 3 short sentences and 35 words, with the deciding identifiers in backticks. A branching step may use the mapping form instead \u2014 a lead line, then one '- `value` \u2192 behaviour' line per outgoing edge. An empty string clears it.",
                    },
                    highlights: {
                      type: "array",
                      items: { type: "string" },
                      description: "Replaces the step's highlights \u2014 the 0-2 things that matter and are not obvious from the summary, such as a rule that changes what this unit does or the condition behind another outgoing edge. Prefix an inferred reason with 'Likely:'. Omit to leave them alone; an empty array clears them.",
                    },
                    anchors: {
                      type: "array",
                      items: { type: "string" },
                      description: "Replaces the step's code anchors, at most 2 jump points into this unit. Omit to leave them alone; an empty array clears them.",
                    },
                    files: {
                      type: "array",
                      items: { type: "string" },
                      description: "Replaces the step's files. Omit to leave them alone.",
                    },
                    facts: {
                      type: "array",
                      items: { type: "string" },
                      description: "Replaces the step's detail layer \u2014 full reads and writes, guards, SQL conditions, exceptions, emitted events \u2014 which is kept but never drawn on the card. Omit to leave it alone; an empty array clears it.",
                    },
                    next: {
                      type: "array",
                      items: { type: "string" },
                      description: "Rewires the step: it flows into exactly these ids, and an empty array ends the branch. On an insert, passing 'next' is how you branch \u2014 the step you inserted after keeps everything it already pointed at. Omit it on an insert and the new step goes in series, taking over what 'after' pointed at.",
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
        {
          name: "setPlan",
          description:
            "Draw the plan you are holding as a grid of cubes the user can look at, one cube per piece of the plan. Call it in plan mode as soon as the plan has shape, and again whenever that shape changes. Each piece carries two lists: the decisions already settled and the ones still open. You never send a score -- the page colours a cube red to green by what fraction of its decisions are settled, and makes it taller the more decisions it has, so a short red cube is a piece nobody has thought about. This replaces the whole plan for that directory, so send every piece. If a plan may already exist here, call getPlan first and merge, or you will wipe decisions an earlier session settled.",
          inputSchema: {
            type: "object",
            properties: {
              pieces: {
                type: "array",
                description: "Every piece of the plan, in the order they should be laid out. 4-12 is the useful range.",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string", description: "Stable id for this piece; keep it the same across redraws or the user's selection is lost" },
                    label: { type: "string", description: "2-6 words, the thing this piece of the plan decides" },
                    summary: { type: "string", description: "One or two sentences on what this piece covers" },
                    settled: {
                      type: "array",
                      items: { type: "string" },
                      description: "Decisions already made, one short line each",
                    },
                    open: {
                      type: "array",
                      items: { type: "string" },
                      description: "Decisions still unmade, one short question each",
                    },
                  },
                  required: ["id", "label", "settled", "open"],
                },
              },
              cwd: {
                type: "string",
                description: "Your working directory, absolute. The plan belongs to this repo and outlives your session.",
              },
            },
            required: ["pieces", "cwd"],
          },
        },
        {
          name: "setPlanHardness",
          description:
            "Move decisions from open to settled as they get made, so the cubes harden from red to green while the user watches. Send only the pieces that changed, and for each one resend its whole settled and open lists -- they replace what was there. Use this rather than setPlan whenever the shape of the plan is the same and only the state of its decisions moved, which is the usual case while a plan is being probed.",
          inputSchema: {
            type: "object",
            properties: {
              pieces: {
                type: "array",
                description: "Only the pieces whose decisions moved; the rest are left alone.",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string", description: "Stable id for this piece; keep it the same across redraws or the user's selection is lost" },
                    label: { type: "string", description: "2-6 words, the thing this piece of the plan decides" },
                    summary: { type: "string", description: "One or two sentences on what this piece covers" },
                    settled: {
                      type: "array",
                      items: { type: "string" },
                      description: "Decisions already made, one short line each",
                    },
                    open: {
                      type: "array",
                      items: { type: "string" },
                      description: "Decisions still unmade, one short question each",
                    },
                  },
                  required: ["id", "settled", "open"],
                },
              },
              cwd: {
                type: "string",
                description: "Your working directory, absolute. It says which repo's plan to update.",
              },
            },
            required: ["pieces", "cwd"],
          },
        },
        {
          name: "getPlan",
          description:
            "Read the plan already drawn for this repo. A plan outlives the session that drew it, so a fresh session has no idea what earlier ones settled -- call this before setPlan and merge, rather than overwriting decisions you cannot see.",
          inputSchema: {
            type: "object",
            properties: {
              cwd: {
                type: "string",
                description: "Your working directory, absolute. It says which repo's plan to read.",
              },
            },
            required: ["cwd"],
          },
        },
        {
          name: "getSelectedPlan",
          description:
            "Which pieces of the plan the user has clicked on the canvas, with their settled and open decisions. Call it when the user says 'this piece' or 'these' and you need to know what they are pointing at.",
          inputSchema: {
            type: "object",
            properties: {
              cwd: {
                type: "string",
                description: "Your working directory, absolute. It says which repo's plan to read.",
              },
            },
            required: ["cwd"],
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
