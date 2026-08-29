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
assert.deepEqual(Object.keys(step.properties).sort(), ["description", "files", "id", "label", "next"]);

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

const bad = await post({ jsonrpc: "2.0", id: 3, method: "nope" });
assert.equal(bad.json.error.code, -32601);

const res = await fetch(`http://127.0.0.1:${PORT}/mcp`);
assert.equal(res.status, 405);

s._http.close();
console.log("http transport checks passed:", names.length, "tools");
