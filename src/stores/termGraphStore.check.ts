// npx esbuild src/stores/termGraphStore.check.ts --bundle --platform=node --outfile=/tmp/termgraph.cjs && node /tmp/termgraph.cjs
import assert from "node:assert/strict";
import { GRID, merge, remove, type TermGraph } from "./termGraphStore";

const empty: TermGraph = { open: false, width: 420, nodes: [], edges: [] };

const g1 = merge(empty, {
  nodes: [{ title: "mobile_line", kind: "table" }, { title: "createLine" }, { title: "LineWorker" }],
  edges: [{ from: "createLine", to: "mobile_line", label: "writes" }, { from: "nope", to: "mobile_line" }],
});
assert.equal(g1.open, true);
assert.deepEqual(g1.nodes.map((n) => n.id), ["mobile_line", "createLine", "LineWorker"]);
assert.equal(g1.edges.length, 1, "an edge to a missing node is dropped");
for (const n of g1.nodes) assert.ok(n.x % GRID === 0 && n.y % GRID === 0, `${n.id} off grid`);
const line = g1.nodes.find((n) => n.id === "mobile_line")!;
const create = g1.nodes.find((n) => n.id === "createLine")!;
assert.ok(create.x < line.x, "laid out left to right along edges");

const moved = { ...g1, nodes: g1.nodes.map((n) => (n.id === "mobile_line" ? { ...n, x: 1000, y: 1000, description: "mine" } : n)) };
const g2 = merge(moved, { nodes: [{ title: "mobile_line", kind: "view" }, { title: "port_request" }] });
const line2 = g2.nodes.find((n) => n.id === "mobile_line")!;
assert.deepEqual([line2.x, line2.y, line2.kind, line2.description], [1000, 1000, "view", "mine"], "update keeps position and user note");

const bent = { ...g2, edges: g2.edges.map((e) => ({ ...e, centerX: 300, centerY: 40 })) };
const g2b = merge(bent, { edges: [{ from: "createLine", to: "mobile_line", label: "reads" }] });
assert.deepEqual([g2b.edges[0].label, g2b.edges[0].centerX, g2b.edges[0].centerY], ["reads", 300, 40], "re-sent edge keeps its bend");

const g3 = remove(g2, ["mobile_line"]);
assert.equal(g3.nodes.length, 3);
assert.equal(g3.edges.length, 0, "removing a node removes its edges");

console.log("termGraphStore ok");
