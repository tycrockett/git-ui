import assert from "node:assert/strict";
import {
  activeTab,
  applyHide,
  applyMove,
  applyPin,
  cursor,
  isAvailable,
  keepsOverlayOpen,
  neighborPath,
  type WorkspaceState,
} from "./workspaceActions.ts";

const state = (
  pinned: string[],
  tabs: string[],
  directory: string,
  hidden: string[] = []
): WorkspaceState => {
  const tab = (path: string) => (hidden.includes(path) ? { path, hidden: true } : { path });
  return { pinned: pinned.map(tab), tabs: tabs.map(tab), directory };
};

const paths = (list: { path: string }[]) => list.map((t) => t.path);

const base = state(["p1", "p2"], ["a", "b", "c"], "b");
assert.deepEqual(cursor(base), { list: "tabs", index: 1, count: 3 });
assert.deepEqual(cursor(state(["p1", "p2"], ["a"], "p2")), {
  list: "pinned",
  index: 1,
  count: 2,
});
assert.equal(cursor(state(["p1"], ["a"], "/somewhere/else")), null, "untabbed directory has no cursor");

assert.equal(activeTab(base)?.path, "b");
assert.equal(activeTab(state(["p1"], ["a"], "/gone")), null);

assert.equal(isAvailable(state(["p1"], ["a", "b"], "a"), "move-up"), false, "first row cannot move up");
assert.equal(isAvailable(state(["p1"], ["a", "b"], "b"), "move-down"), false, "last row cannot move down");
assert.equal(isAvailable(state([], ["a", "b"], "a"), "prev"), false, "top of the strip has no prev");
assert.equal(isAvailable(state(["p1"], ["a", "b"], "a"), "prev"), true, "prev crosses into pinned");
assert.equal(isAvailable(state(["p1"], ["a"], "/gone"), "close"), false, "no cursor, nothing to close");

assert.equal(neighborPath(state(["p1"], ["a", "b"], "a"), -1), "p1", "prev crosses pinned→tabs boundary");
assert.equal(neighborPath(state(["p1"], ["a", "b"], "p1"), 1), "a", "next crosses pinned→tabs boundary");
assert.equal(neighborPath(state(["p1"], ["a", "b"], "b"), 1), null);
assert.equal(neighborPath(state([], ["a", "h", "b"], "a", ["h"]), 1), "b", "hidden rows are skipped");

assert.deepEqual(paths(applyMove(base, -1).tabs), ["b", "a", "c"]);
assert.deepEqual(paths(applyMove(base, 1).tabs), ["a", "c", "b"]);
assert.deepEqual(paths(applyMove(base, 1).pinned), ["p1", "p2"], "moving a tab leaves pinned alone");
assert.deepEqual(
  paths(applyMove(state(["p1", "p2"], ["a"], "p2"), -1).pinned),
  ["p2", "p1"],
  "pinned rows move within their own list"
);

const withHidden = state([], ["a", "h", "b"], "a", ["h"]);
assert.deepEqual(
  paths(applyMove(withHidden, 1).tabs),
  ["b", "h", "a"],
  "hidden row keeps its slot; the two visible rows swap around it"
);

const pinnedOnce = applyPin(state(["p1"], ["a", "b"], "a"));
assert.deepEqual(paths(pinnedOnce.pinned), ["p1", "a"]);
assert.deepEqual(paths(pinnedOnce.tabs), ["b"]);
const roundTrip = applyPin({ ...pinnedOnce, directory: "a" });
assert.deepEqual(paths(roundTrip.pinned), ["p1"]);
assert.deepEqual(paths(roundTrip.tabs), ["b", "a"]);
assert.equal(
  [...roundTrip.pinned, ...roundTrip.tabs].filter((t) => t.path === "a").length,
  1,
  "a path is in tabs xor pinned, never both"
);

const hidden = applyHide(state(["p1"], ["a", "b"], "b"));
assert.deepEqual(hidden.tabs.find((t) => t.path === "b")?.hidden, true);
assert.equal(cursor({ ...hidden, directory: "b" }), null, "hiding the active tab drops the cursor");

assert.equal(keepsOverlayOpen("move-up"), true);
assert.equal(keepsOverlayOpen("move-down"), true);
assert.equal(keepsOverlayOpen("next"), false);
assert.equal(keepsOverlayOpen("pin"), false);

assert.deepEqual(base.tabs.map((t) => t.path), ["a", "b", "c"], "inputs are never mutated");

console.log("ok — workspace actions: cursor, edges, hidden rows, pin xor");
