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
const tool = (name) => {
  const found = list.json.result.tools.find((t) => t.name === name);
  assert.ok(found, `${name} missing from tools/list: ${names.join(",")}`);
  return found;
};

// The ontology tools are the whole point of this server, so their names are pinned:
// a rename that misses useMcpBridge's switch fails here rather than at runtime.
// sendToTerminals must keep its name: the renderer switch in useMcpBridge is matched
// on it, and a silent rename would make the agent spawn terminals again.
tool("sendToTerminals");
for (const n of ["getContext", "getSelection", "getSnapshot", "createShapes", "updateShapes", "deleteShapes", "connectShapes", "groupShapes", "addText", "focusRegion", "attachCodeReference", "getCodeReferences", "proposeChanges", "annotate"])
  assert.ok(/^[a-zA-Z0-9_-]{1,64}$/.test(tool(`whiteboard_${n}`).name));
// askFleet is matched on by the same switch, and it is the only way a terminal reaches the
// Fleet thread -- renamed and unmatched, a child's question vanishes with no error anywhere.
const ask = tool("askFleet");
assert.deepEqual(ask.inputSchema.required, ["cwd", "text"], "askFleet must demand the caller's cwd: there is no per-caller identity on the connection");

for (const name of [
  "upsertContainers",
  "upsertComponents",
  "setRelationships",
  "removeContainers",
  "removeComponents",
  "removeRelationships",
  "getOntology",
  "getSelection",
  "showInBolt",
]) {
  const t = tool(name);
  // cwd is required everywhere: it is which repo's model this is.
  assert.ok(t.inputSchema.required.includes("cwd"), `${name} must require cwd`);
}

// The flow and plan paradigms are gone. Their tools must be too, or a caller keeps
// drawing into a page that no longer exists.
for (const gone of ["setFlow", "editFlow", "showInFlow", "setFlowStepStatus", "setPlan", "setPlanHardness", "getPlan", "getSelectedPlan", "getSelectedFlow"])
  assert.ok(!names.includes(gone), `${gone} should have been removed`);

const containers = tool("upsertContainers");
assert.deepEqual(containers.inputSchema.required, ["containers", "cwd"]);
assert.deepEqual(
  Object.keys(containers.inputSchema.properties.containers.items.properties).sort(),
  ["componentIds", "description", "id", "inputPorts", "name", "outputPorts", "parentId", "purpose", "reasoning", "state"],
);
// A port with no name says nothing, so the schema insists on one.
assert.deepEqual(containers.inputSchema.properties.containers.items.properties.inputPorts.items.required, ["name"]);

const components = tool("upsertComponents");
assert.deepEqual(components.inputSchema.required, ["components", "cwd"]);
const componentFields = components.inputSchema.properties.components.items.properties;
assert.deepEqual(
  Object.keys(componentFields).sort(),
  ["anchorReason", "codeReferences", "description", "id", "layer", "metadata", "name", "parentId", "spatialRole", "state", "type"],
);
// All 26 ontology types and all 6 lifecycle states reach the caller as an enum, or it
// guesses -- and a guessed type is a wrong icon.
assert.equal(componentFields.type.enum.length, 26);
assert.deepEqual(componentFields.state.enum, [
  "discovered",
  "proposed",
  "hardened",
  "implementing",
  "implemented",
  "uncertain",
]);
assert.ok(componentFields.type.enum.includes("scheduled_job"));
assert.ok(componentFields.type.enum.includes("external_vendor"));
assert.ok(componentFields.type.enum.includes("human_role"));
assert.deepEqual(componentFields.codeReferences.items.required, ["path"]);

const relationships = tool("setRelationships");
assert.equal(relationships.inputSchema.properties.relationships.items.properties.type.enum.length, 18);
assert.deepEqual(relationships.inputSchema.properties.relationships.items.required, ["source", "target", "type"]);

assert.deepEqual(tool("removeContainers").inputSchema.required, ["ids", "cwd"]);
assert.ok(tool("removeContainers").inputSchema.properties.withComponents);
assert.deepEqual(tool("removeComponents").inputSchema.required, ["ids", "cwd"]);
assert.deepEqual(tool("removeRelationships").inputSchema.required, ["relationships", "cwd"]);
assert.deepEqual(Object.keys(tool("getSelection").inputSchema.properties), ["cwd"]);
assert.deepEqual(
  Object.keys(tool("showInBolt").inputSchema.properties).sort(),
  ["collapse", "cwd", "expand", "filter", "highlight", "note", "select"],
);
assert.deepEqual(
  Object.keys(tool("getOntology").inputSchema.properties).sort(),
  ["cwd", "depth", "includeRelationships", "rootId", "states", "types"],
);

// The descriptions are the contract with the model, and every rule below is one a
// graph is wrong without. Losing one to an edit of this very long prose is silent, so
// each gets an assertion of its own.
const clustering = containers.description;
assert.match(clustering, /NOT required to correspond to a directory/);
assert.match(clustering, /must not recreate the repository's directory structure/);
assert.match(clustering, /BOUNDARY SIGNALS, in descending importance/);
assert.match(clustering, /Shared responsibility/);
assert.match(clustering, /Shared change surface/);
assert.match(clustering, /Treat proximity as supporting evidence only/);
assert.match(clustering, /Prefer a shallow hierarchy/);
assert.match(clustering, /PORTS ARE THE BOUNDARY/);
assert.match(clustering, /because the semantic understanding changed, never because the repository structure changed/);
assert.match(clustering, /A plan does not create plan nodes/);
assert.match(clustering, /reasoning IS NOT DECORATION/);

const classifying = components.description;
assert.match(classifying, /DO NOT CREATE A COMPONENT FOR EVERY SYMBOL/);
assert.match(classifying, /prefer making it a child of a larger component rather than a peer/);
assert.match(classifying, /STATE IS THE LIFECYCLE, NOT A SCORE/);
assert.match(classifying, /CODE IS EVIDENCE, NOT STRUCTURE/);
assert.match(classifying, /never replaced by a second set of nodes/);
// Type now decides silhouette, colour, zoom tier and neighbourhood. A caller that
// does not know that treats it as a label and puts things in the wrong district.
assert.match(classifying, /TYPE IS FOUR DECISIONS, NOT A LABEL/);
assert.match(classifying, /metadata\.role/);
assert.match(componentFields.metadata.description, /outside\|edge\|surface\|compute\|policy\|data\|automation\|concept/);

assert.match(relationships.description, /contains IS HIERARCHY/);
assert.match(relationships.description, /Hierarchy is stored once/);
assert.match(relationships.description, /not which function calls which function/);
assert.match(relationships.description, /Do not attempt to record every possible relationship/);
assert.match(relationships.description, /RELATIONSHIPS PLACE THINGS/);
assert.match(tool("showInBolt").description, /This is the answer to a question about a node — not a redraw/);
assert.match(tool("getOntology").description, /Read before you write/);

// runCommand reaches the whole palette, so the description is the only thing telling
// the caller which verbs it may not reach. Losing it re-opens del/commit/merge.
const run = tool("runCommand");
assert.deepEqual(run.inputSchema.required, ["command", "cwd"]);
assert.match(run.description, /Only four verbs are reachable/);
for (const gone of ["del", "commit", "merge", "stash", "push"])
  assert.ok(run.description.includes(`\`${gone}\``), `runCommand must say ${gone} is off limits`);

const bad = await post({ jsonrpc: "2.0", id: 3, method: "nope" });
assert.equal(bad.json.error.code, -32601);

const res = await fetch(`http://127.0.0.1:${PORT}/mcp`);
assert.equal(res.status, 405);

// A selection belongs to the workspace it was made in: the other directory's session
// would be left pointing at a file in a repo it is not running in.
const client = (workspace) => ({
  readyState: 1,
  OPEN: 1,
  sent: [],
  _workspace: workspace,
  send(msg) {
    this.sent.push(JSON.parse(msg));
  },
});
const a = client("/repo/a");
const b = client("/repo/b");
s._wss = { clients: [a, b] };

s.broadcastSelection({ cwd: "/repo/a/", filePath: "/repo/a/src/x.ts", selection: null });
assert.equal(a.sent.length, 1);
assert.equal(b.sent.length, 0);
assert.equal(a.sent[0].method, "selection_changed");
assert.equal(a.sent[0].params.filePath, "/repo/a/src/x.ts");
assert.ok(!("cwd" in a.sent[0].params), "cwd is routing, not something the CLI is told");

// The clear has to reach the same session, so it carries a cwd too.
s.broadcastSelection({ cwd: "/repo/b", filePath: undefined, selection: null });
assert.equal(a.sent.length, 1);
assert.equal(b.sent.length, 1);

// A caller that does not say where it is still reaches everyone, as before.
s.broadcastSelection({ filePath: "/repo/a/src/x.ts", selection: null });
assert.equal(a.sent.length, 2);
assert.equal(b.sent.length, 2);
s._wss = null;

s._http.close();
console.log("http transport checks passed:", names.length, "tools");
