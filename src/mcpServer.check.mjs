// node src/mcpServer.check.mjs   (needs port 41777 free)
import assert from "node:assert/strict";
import { McpServer } from "./mcpServer.js";

const s = new McpServer();
s._startHttp();
await new Promise((r) => setTimeout(r, 300));

const post = async (body) => {
  const res = await fetch("http://127.0.0.1:41777/mcp", {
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
assert.ok(names.includes("setCallgraphFocus"), names.join(","));
const tool = list.json.result.tools.find((t) => t.name === "setCallgraphFocus");
assert.deepEqual(tool.inputSchema.required, ["paths"]);
assert.deepEqual(tool.inputSchema.properties.paths.items.required, ["path", "role"]);

const bad = await post({ jsonrpc: "2.0", id: 3, method: "nope" });
assert.equal(bad.json.error.code, -32601);

const res = await fetch("http://127.0.0.1:41777/mcp");
assert.equal(res.status, 405);

s._http.close();
console.log("http transport checks passed:", names.length, "tools");
