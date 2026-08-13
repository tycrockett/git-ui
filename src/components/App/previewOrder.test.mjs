// node src/components/App/previewOrder.test.mjs
import assert from "node:assert/strict";

const previewOrder = (list, dragPath, overPath) => {
  if (!dragPath || !overPath || dragPath === overPath) return list;
  const from = list.findIndex((t) => t.path === dragPath);
  const to = list.findIndex((t) => t.path === overPath);
  if (from < 0 || to < 0) return list;
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};

const L = ["a", "b", "c", "d"].map((path) => ({ path }));
const paths = (r) => r.map((t) => t.path).join("");

assert.equal(paths(previewOrder(L, "a", "c")), "bcad");
assert.equal(paths(previewOrder(L, "d", "b")), "adbc");

// Same input twice must give the same answer — a preview folded into itself
// would drift, which is why the caller always passes the committed list.
assert.equal(
  paths(previewOrder(L, "a", "c")),
  paths(previewOrder(L, "a", "c"))
);

// Untouched (same reference) when the drag can't apply — this identity is what
// handleDrop uses to decide which list to commit.
assert.equal(previewOrder(L, null, "c"), L);
assert.equal(previewOrder(L, "a", null), L);
assert.equal(previewOrder(L, "a", "a"), L);
assert.equal(previewOrder(L, "zz", "c"), L, "drag from another group");
assert.equal(previewOrder(L, "a", "zz"), L, "drop onto another group");

assert.equal(paths(L), "abcd", "input must not be mutated");

console.log("previewOrder: 9 assertions passed");
