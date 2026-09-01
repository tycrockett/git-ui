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
      tags: ["API · WEBSOCKET", "GUARD"],
      summary: "Routes one JSON-RPC tool call to the renderer.",
      highlights: ["The cwd, not the connection, says whose flow it is.", "Likely: keeps forks off the wrong session."],
      anchors: ["_dispatchJsonRpc()", "mcpServer.js:266"],
      facts: ["Loads: the tool name and its arguments", "no colon here so no lead"],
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
assert.ok(md.includes("`call` · API · WEBSOCKET · GUARD"), md);
assert.ok(md.includes("Routes one JSON-RPC tool call to the renderer."), md);
assert.ok(md.includes("- The cwd, not the connection, says whose flow it is."), md);
// An inferred highlight stays marked as a guess in the PR comment too.
assert.ok(md.includes("- *Likely:* keeps forks off the wrong session."), md);
assert.ok(md.includes("**Anchors** `_dispatchJsonRpc()` · `mcpServer.js:266`"), md);
assert.ok(md.includes("**Files** `src/mcpServer.js`"), md);
// Facts are the detail layer, so they go behind a fold rather than on the card.
assert.ok(md.includes("<details><summary>Details</summary>"), md);
assert.ok(md.includes("- **Loads:** the tool name and its arguments"), md);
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

// A branch mapping keeps its rows: flattened, the condition and the edges it selects
// run together into one sentence. Plain lines stay one markdown paragraph either way.
const branching = buildFlowMarkdown(
  {
    steps: [
      step("s", "Step", { summary: "Branches on `outcome`:\n- `ok` -> commit\n- `bad` -> roll back" }),
    ],
    edges: [],
  },
  { date: new Date("2026-08-28T00:00:00Z") },
);
assert.ok(branching.includes("Branches on `outcome`:\n- `ok` -> commit\n- `bad` -> roll back\n"), branching);

console.log("flowExport checks passed");
