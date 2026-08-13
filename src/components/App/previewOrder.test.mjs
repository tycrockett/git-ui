// node src/components/App/previewOrder.test.mjs
import assert from "node:assert/strict";

const previewOrder = (list, dragPath, beforePath) => {
  if (!dragPath) return list;
  const moved = list.find((t) => t.path === dragPath);
  if (!moved) return list;
  const next = list.filter((t) => t.path !== dragPath);
  const at = beforePath ? next.findIndex((t) => t.path === beforePath) : -1;
  if (at < 0) next.push(moved);
  else next.splice(at, 0, moved);
  const same = next.every((t, i) => t === list[i]);
  return same ? list : next;
};

const L = ["a", "b", "c", "d", "e"].map((path) => ({ path }));
const paths = (r) => r.map((t) => t.path).join("");

// The reported bug: 5th row dropped in front of the 2nd must land 2nd, not 3rd.
assert.equal(paths(previewOrder(L, "e", "b")), "aebcd");

// Same visual slot, opposite direction — an index-based target is off by one on
// exactly one of these two, which is why the target is "before this row".
assert.equal(paths(previewOrder(L, "a", "d")), "bcade");
assert.equal(paths(previewOrder(L, "d", "a")), "dabce");

assert.equal(paths(previewOrder(L, "a", null)), "bcdea", "null appends");
assert.equal(paths(previewOrder(L, "c", "a")), "cabde", "to the front");

// Idempotent: the caller always re-derives from the committed list, so feeding
// the same hover twice must not drift.
assert.equal(paths(previewOrder(L, "e", "b")), paths(previewOrder(L, "e", "b")));

// Same reference back when nothing moves — handleDrop uses this identity to
// decide which of the two lists to commit.
assert.equal(previewOrder(L, null, "c"), L, "no drag");
assert.equal(previewOrder(L, "zz", "c"), L, "dragged row in another group");
assert.equal(previewOrder(L, "b", "c"), L, "already in that slot");
assert.equal(previewOrder(L, "e", null), L, "already last");

assert.equal(paths(L), "abcde", "input must not be mutated");

console.log("previewOrder: 11 assertions passed");
