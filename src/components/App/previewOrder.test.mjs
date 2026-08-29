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

const targetBefore = (peers, draggedTop) =>
  peers.find((p) => p.bottom > draggedTop)?.path ?? null;

// Five 100px rows at y=0,100,...,400.
const row = (path, i) => ({ path, top: i * 100, bottom: i * 100 + 100 });
const ROWS = ["a", "b", "c", "d", "e"].map(row);
const without = (p) => ROWS.filter((r) => r.path !== p);

// Dragging "e" (origin top 400) upward. Resting on its own top is a no-op.
assert.equal(targetBefore(without("e"), 400), null, "unmoved appends");
// Its top edge crosses d's bottom line the instant it moves — one slot up.
assert.equal(targetBefore(without("e"), 399), "d");
// Overlapping b at all puts it in front of b, without having to clear b's top.
assert.equal(targetBefore(without("e"), 199), "b");
assert.equal(targetBefore(without("e"), 0), "a", "to the very front");

// Downward is the same rule, no direction branch: "a" must clear b's bottom.
assert.equal(targetBefore(without("a"), 0), "b", "unmoved is a no-op");
assert.equal(targetBefore(without("a"), 199), "b", "not yet past b");
assert.equal(targetBefore(without("a"), 201), "c", "past b's bottom line");

console.log("previewOrder + targetBefore: 18 assertions passed");
