// npx esbuild src/services/flowExport.check.ts --bundle --platform=node --outfile=/tmp/fe.cjs && node /tmp/fe.cjs
import assert from "node:assert/strict";
import { buildFlowMarkdown } from "./flowExport";
import type { Flow } from "../stores/flowStore";

const step = (id: string, label: string, extra: Partial<Flow["steps"][0]> = {}) => ({
  id,
  label,
  files: [],
  ...extra,
});

const forked: Flow = {
  steps: [
    step("call", "Claude calls a tool", {
      files: ["src/mcpServer.js"],
      tag: "API · websocket",
      facts: ["Loads: the tool name and its arguments", "no colon here so no lead"],
      anchors: ["_dispatchJsonRpc()", "mcpServer.js:266"],
    }),
    step("ws", "Websocket transport"),
    step("http", "HTTP transport"),
    step("orphan", "Nothing points here"),
  ],
  edges: [
    { source: "call", target: "ws" },
    { source: "call", target: "http" },
  ],
};

const md = buildFlowMarkdown(forked, {
  label: "mcp",
  directory: "/repo",
  date: new Date("2026-08-28T00:00:00Z"),
});

assert.ok(md.startsWith("## Flow — mcp\n"), md);
assert.ok(md.includes("/repo · drawn in Bolt on 2026-08-28"), md);
assert.ok(md.includes("```mermaid\nflowchart TD"), md);

// Both branches survive: the export reads flow.edges, not the array spine.
assert.ok(md.includes("  call --> ws"), md);
assert.ok(md.includes("  call --> http"), md);
// A step nothing wires to is still declared, or it vanishes from the diagram.
assert.ok(md.includes('  orphan["Nothing points here"]'), md);
// The spine is not invented: nothing wires ws to http just because they adjoin.
assert.ok(!md.includes("ws --> http"), md);

assert.ok(md.includes("### 1. Claude calls a tool"), md);
assert.ok(md.includes("`call` · API · websocket"), md);
assert.ok(md.includes("- **Loads:** the tool name and its arguments"), md);
assert.ok(md.includes("**Anchors** `_dispatchJsonRpc()` · `mcpServer.js:266`"), md);
assert.ok(md.includes("**Files** `src/mcpServer.js`"), md);
// A fact with no lead is still a bullet, just without the bolded half.
assert.ok(md.includes("- no colon here so no lead"), md);
// A step with nothing but a label gets its heading and its id, and no empty
// Anchors or Files line under it.
assert.ok(md.includes("### 4. Nothing points here\n\n`orphan`\n"), md);
assert.ok(!md.includes("**Files** \n"), md);

// An id mermaid cannot take is sanitized in the fence and kept whole in the table.
const awkward = buildFlowMarkdown(
  {
    steps: [step("a.b/c", 'Reads the "flow" file'), step("a-b-c", "Collides once sanitized")],
    edges: [{ source: "a.b/c", target: "a-b-c" }],
  },
  { date: new Date("2026-08-28T00:00:00Z") },
);
assert.ok(awkward.includes('a_b_c["Reads the #quot;flow#quot; file"]'), awkward);
assert.ok(awkward.includes("a_b_c_2["), awkward);
assert.ok(awkward.includes("  a_b_c --> a_b_c_2"), awkward);
assert.ok(awkward.includes("\n`a.b/c`\n"), awkward);
assert.ok(awkward.startsWith("## Flow\n"), awkward);

// A newline inside a step's text would otherwise split the markdown into a block
// of its own, orphaned from the step it belongs to.
const messy = buildFlowMarkdown(
  { steps: [step("s", "Step", { description: "reads a\nthen writes" })], edges: [] },
  { date: new Date("2026-08-28T00:00:00Z") },
);
assert.ok(messy.includes("reads a then writes"), messy);

console.log("flowExport checks passed");
