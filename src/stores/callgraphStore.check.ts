// npx esbuild src/stores/callgraphStore.check.ts --bundle --platform=node --outfile=/tmp/c.cjs && node /tmp/c.cjs
import assert from "node:assert/strict";
import { createStore } from "jotai";
import {
  toRepoRelative,
  callGraphAtom,
  focusSetAtom,
  depthFilterAtom,
  displayGraphAtom,
  focusedNodeIdsAtom,
  type FocusRole,
} from "./callgraphStore";
import type { VizGraph } from "../services/vizGraph";

const DIR = "/Users/me/repo";

assert.equal(toRepoRelative(`${DIR}/src/a.ts`, DIR), "src/a.ts");
assert.equal(toRepoRelative(`file://${DIR}/src/a.ts`, DIR), "src/a.ts");
assert.equal(toRepoRelative("./src/a.ts", DIR), "src/a.ts");
assert.equal(toRepoRelative("src/a.ts", DIR), "src/a.ts");
assert.equal(toRepoRelative("  src/a.ts  ", DIR), "src/a.ts");
assert.equal(toRepoRelative(`${DIR}/`, DIR), "");
assert.equal(toRepoRelative("/elsewhere/x.ts", DIR), "/elsewhere/x.ts");
assert.equal(toRepoRelative(`${DIR}-other/x.ts`, DIR), `${DIR}-other/x.ts`);

// a → b → c → d, with e unconnected
const chain: [string, string[], string[]][] = [
  ["a", ["b"], []],
  ["b", ["c"], ["a"]],
  ["c", ["d"], ["b"]],
  ["d", [], ["c"]],
  ["e", [], []],
];
const graph: VizGraph = {
  nodes: new Map(chain.map(([id]) => [id, { id, type: "ts", label: id }])),
  edges: [
    { source: "a", target: "b" },
    { source: "b", target: "c" },
    { source: "c", target: "d" },
  ],
  adjacency: new Map(chain.map(([id, out, inc]) => [id, { outgoing: out, incoming: inc }])),
};

function focused(entries: [string, FocusRole][], depth: 1 | 2 | 3 | "all") {
  const store = createStore();
  store.set(callGraphAtom, graph);
  store.set(depthFilterAtom, depth);
  store.set(focusSetAtom, new Map(entries));
  return { ids: [...store.get(focusedNodeIdsAtom)].sort(), store };
}

assert.deepEqual(focused([["a", "focus"]], 1).ids, ["a", "b"]);
assert.deepEqual(focused([["a", "focus"]], 2).ids, ["a", "b", "c"]);
assert.deepEqual(focused([["a", "focus"]], "all").ids, ["a", "b", "c", "d"]);

// context paths appear but never expand
assert.deepEqual(focused([["c", "context"]], 2).ids, ["c"]);
assert.deepEqual(focused([["a", "focus"], ["e", "context"]], 1).ids, ["a", "b", "e"]);

// an empty focus set means an empty canvas, not the whole graph
assert.deepEqual(focused([], 2).ids, []);

// a path the import graph has never seen becomes an edgeless node
const orphan = focused([["docs/new.md", "focus"]], 2);
assert.deepEqual(orphan.ids, ["docs/new.md"]);
const withOrphan = orphan.store.get(displayGraphAtom)!;
assert.equal(withOrphan.nodes.get("docs/new.md")?.type, "md");
assert.equal(withOrphan.nodes.get("docs/new.md")?.label, "new.md");
assert.equal(withOrphan.nodes.size, graph.nodes.size + 1);
assert.equal(graph.nodes.size, 5);

console.log("callgraphStore checks passed");
