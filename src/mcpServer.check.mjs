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
  ["anchors", "facts", "files", "highlights", "id", "label", "next", "summary", "tags"],
);
// The node content rules live entirely in the tool text. If they stop reaching
// claude the cards quietly go back to being paragraphs, and nothing else catches
// it -- so the rules that do the most work are asserted one by one.
assert.match(step.properties.tags.description, /DB . ATOMIC CLAIM/);
assert.match(step.properties.anchors.description, /db\.dart:613/);
// The budget: every number the card is built around.
assert.match(step.properties.label.description, /normally 2-6 words, max 8 words/);
// A title names its subject: a bare mechanism verb tells the reader nothing.
assert.match(step.properties.label.description, /'Reject Invalid Member Mutation', not 'Reject'/);
assert.match(tool.description, /TITLES NAME THEIR SUBJECT/);
// The graph is a map of the code: the identifiers that decide what happens next are
// the point of a node, and a branching node exists to name the one that picks its
// edges. Without these the cards go back to "takes the appropriate action".
assert.match(tool.description, /GROUND IT IN IDENTIFIERS/);
assert.match(tool.description, /BRANCHING NODES/);
assert.match(tool.description, /order_status/);
assert.match(step.properties.summary.description, /mapping form/);
// Prose spent on a file name is prose the anchors already carry.
assert.match(tool.description, /REFERENCES/);
assert.match(tool.description, /EVERY SENTENCE JUSTIFIES ITSELF/);
assert.match(tool.description, /FAILURE MECHANICS ARE NOT NODES/);
assert.match(tool.description, /ONE FLOW, ONE MENTAL MODEL/);
assert.match(tool.description, /THE TITLES ARE THE FLOW/);
assert.match(step.properties.summary.description, /3 short sentences and 35 words/);
assert.match(step.properties.highlights.description, /0-2/);
assert.match(step.properties.tags.description, /up to 3/);
assert.match(step.properties.anchors.description, /Up to 2/);
assert.match(tool.description, /Title 8 words\. Tags 3\. Summary 35 words\. Highlights 2\. Anchors 2\./);
// A node is behaviour, not a call graph, and the checklist belongs off the card.
assert.match(tool.description, /smallest meaningful unit of behaviour/);
assert.match(tool.description, /Do NOT open a new node every time the code calls another function/);
assert.match(tool.description, /never drawn on the card/);
assert.match(step.properties.highlights.description, /NOT a checklist of every read, write, guard/);
// Inferred intent has to stay marked as inferred.
assert.match(tool.description, /Never present inferred intent as confirmed/);
assert.match(step.properties.highlights.description, /Likely:/);
// The connectors already say sequence; saying it again wastes the card.
assert.match(tool.description, /DO NOT REPEAT THE GRAPH/);

// A drawn flow holds still. Without these the tool text goes back to asking for a
// redraw after every read, which is how the user loses a layout they arranged.
assert.match(tool.description, /Draw when the user asks for a flow, or when this session has no flow yet/);
assert.match(tool.description, /A question about a step is a question/);
assert.match(step.properties.id.description, /Give every step one/);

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
  ["after", "anchors", "facts", "files", "highlights", "id", "label", "next", "remove", "summary", "tags"],
);
// editFlow does not restate the rules, but it must carry the same budget, or a
// surgical edit becomes the way the limits get quietly ignored.
assert.match(edit.description, /8-word 'label'.*3 'tags'.*35-word 'summary'.*2 'highlights'.*2 'anchors'/s);

// The plan tools. cwd is the storage key here, not caller disambiguation -- a
// plan belongs to the repo and outlives the session that drew it.
const setPlan = list.json.result.tools.find((t) => t.name === "setPlan");
assert.deepEqual(setPlan.inputSchema.required, ["pieces", "cwd"]);
const planPiece = setPlan.inputSchema.properties.pieces.items;
assert.deepEqual(planPiece.required, ["id", "label", "settled", "open"]);
assert.deepEqual(
  Object.keys(planPiece.properties).sort(),
  ["id", "label", "open", "settled", "summary"],
);
// Nothing about the drawing crosses the wire: claude sends decisions, and the
// page derives colour and height. If that stops being said, claude starts
// inventing a score and the honesty of the grid goes with it.
assert.match(setPlan.description, /never send a score/i);
assert.match(setPlan.description, /getPlan first/);

const setHard = list.json.result.tools.find((t) => t.name === "setPlanHardness");
assert.deepEqual(setHard.inputSchema.required, ["pieces", "cwd"]);
assert.deepEqual(setHard.inputSchema.properties.pieces.items.required, ["id", "settled", "open"]);
// A patch resends whole lists; a reader who thinks it appends will lose decisions.
assert.match(setHard.description, /resend its whole settled and open lists/);

for (const name of ["getPlan", "getSelectedPlan"]) {
  const t = list.json.result.tools.find((x) => x.name === name);
  assert.ok(t, `${name} missing`);
  assert.deepEqual(t.inputSchema.required, ["cwd"]);
}

const bad = await post({ jsonrpc: "2.0", id: 3, method: "nope" });
assert.equal(bad.json.error.code, -32601);

const res = await fetch(`http://127.0.0.1:${PORT}/mcp`);
assert.equal(res.status, 405);

s._http.close();
console.log("http transport checks passed:", names.length, "tools");
