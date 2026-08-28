// BOLT_MCP_HTTP_PORT=41999 node src/mcpServer.check.mjs   (override so a running Bolt keeps 41777)
import assert from "node:assert/strict";
import { McpServer } from "./mcpServer.js";

const PORT = Number(process.env.BOLT_MCP_HTTP_PORT) || 41777;
const s = new McpServer();
s._startHttp();
await new Promise((r) => setTimeout(r, 300));
assert.ok(s._http, `nothing listening on ${PORT} -- is Bolt already using it?`);

const post = async (body) => {
  const res = await fetch(`http://127.0.0.1:${PORT}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: res.status === 202 ? null : await res.json() };
};

const init = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
assert.equal(init.status, 200);
assert.equal(init.json.result.protocolVersion, "2025-06-18");
assert.equal(init.json.result.serverInfo.name, "Bolt");

const notif = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
assert.equal(notif.status, 202);

const list = await post({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
const names = list.json.result.tools.map((t) => t.name);
assert.ok(names.includes("setFlow"), names.join(","));
const tool = list.json.result.tools.find((t) => t.name === "setFlow");
// cwd is required: it is the only thing telling one running Claude from another.
assert.deepEqual(tool.inputSchema.required, ["steps", "cwd"]);
const step = tool.inputSchema.properties.steps.items;
assert.deepEqual(step.required, ["label"]);
assert.deepEqual(
  Object.keys(step.properties).sort(),
  ["anchors", "description", "facts", "files", "id", "label", "next", "tag"],
);
// The node content rules live in the tool text; if they stop reaching claude the
// nodes quietly go back to being prose summaries.
assert.match(step.properties.tag.description, /CRON . every 6 min/);
assert.match(step.properties.facts.description, /Loads:/);
assert.match(step.properties.anchors.description, /port_submitter\.dart:182/);
assert.match(tool.description, /meaningful unit of system behaviour/);
assert.match(tool.description, /do NOT split a step just because control passes/);

// The write direction: claude pointing at its own flow, and marking progress on it.
const show = list.json.result.tools.find((t) => t.name === "showInFlow");
assert.deepEqual(show.inputSchema.required, ["cwd"]);
// select and highlight are separate keys on purpose -- pointing must not move the
// user's own selection, so collapsing them would be a behaviour change.
assert.deepEqual(
  Object.keys(show.inputSchema.properties).sort(),
  ["cwd", "filter", "highlight", "note", "select"],
);
const status = list.json.result.tools.find((t) => t.name === "setFlowStepStatus");
assert.deepEqual(status.inputSchema.required, ["steps", "cwd"]);
assert.deepEqual(
  status.inputSchema.properties.steps.items.properties.status.enum,
  ["working", "done", "none"],
);

// The surgical edit: one array, and the verb comes from what the entry carries.
const edit = list.json.result.tools.find((t) => t.name === "editFlow");
assert.deepEqual(edit.inputSchema.required, ["steps", "cwd"]);
const editStep = edit.inputSchema.properties.steps.items;
// Only the id is required: everything else is the change being asked for.
assert.deepEqual(editStep.required, ["id"]);
assert.deepEqual(
  Object.keys(editStep.properties).sort(),
  ["after", "anchors", "description", "facts", "files", "id", "label", "next", "remove", "tag"],
);

const bad = await post({ jsonrpc: "2.0", id: 3, method: "nope" });
assert.equal(bad.json.error.code, -32601);

const res = await fetch(`http://127.0.0.1:${PORT}/mcp`);
assert.equal(res.status, 405);

s._http.close();
console.log("http transport checks passed:", names.length, "tools");
