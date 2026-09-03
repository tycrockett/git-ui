// npx esbuild src/services/ontology/marks.check.ts --bundle --platform=node --outfile=/tmp/marks.cjs && node /tmp/marks.cjs
import assert from "node:assert/strict";
import { TYPE_MARK, edgeWeight, footprint, tierOf, tierOfType, type Tier } from "./marks";
import { ONTOLOGY_TYPES, RELATIONSHIP_TYPES } from "./types";

// Total, or a type added later renders as undefined shape and never appears.
for (const type of ONTOLOGY_TYPES) {
  const mark = TYPE_MARK[type];
  assert.ok(mark, `no mark for ${type}`);
  assert.ok(mark.tier >= 1 && mark.tier <= 4, `${type} tier out of range`);
}
assert.equal(Object.keys(TYPE_MARK).length, ONTOLOGY_TYPES.length);

// Nesting overrules the type: a nested function is how something works, not a thing.
for (const type of ONTOLOGY_TYPES) {
  assert.equal(tierOfType(type, true), 4, `${type} nested should be deep`);
  assert.equal(tierOfType(type, false), TYPE_MARK[type].tier);
}
assert.equal(tierOfType("function", false), 3);
assert.equal(tierOfType("service", false), 2);
assert.equal(tierOfType("domain", false), 1);

// Monotonic: zooming in never takes you to a shallower tier.
{
  for (const start of [1, 2, 3, 4] as Tier[]) {
    let last = 0;
    for (let z = 0.1; z <= 2.0001; z += 0.01) {
      const t = tierOf(z, start);
      assert.ok(t >= last, `tier went backwards at ${z.toFixed(2)} from ${start}`);
      last = t;
    }
  }
}

// The plain thresholds, read from far enough inside each band that hysteresis is
// not in play.
assert.equal(tierOf(0.2, 1), 1);
assert.equal(tierOf(0.5, 1), 2);
assert.equal(tierOf(1.0, 2), 3);
assert.equal(tierOf(1.8, 3), 4);

// Hysteresis: hovering either side of a boundary does not flap the tier.
{
  let tier: Tier = 2;
  for (let i = 0; i < 40; i++) {
    tier = tierOf(i % 2 === 0 ? 0.749 : 0.751, tier);
    assert.equal(tier, 2, "0.75 boundary flapped");
  }
  let deep: Tier = 3;
  for (let i = 0; i < 40; i++) {
    deep = tierOf(i % 2 === 0 ? 0.749 : 0.751, deep);
    assert.equal(deep, 3, "should stay deep until well below the boundary");
  }
  // It still crosses once you actually mean it.
  assert.equal(tierOf(0.6, 3), 2);
}

// The strongest class among a folded edge's types wins.
assert.equal(edgeWeight(["calls"]), "detail");
assert.equal(edgeWeight(["calls", "routes_to"]), "structural");
assert.equal(edgeWeight(["routes_to", "calls"]), "structural");
assert.equal(edgeWeight(["contains"]), "none");
assert.equal(edgeWeight(["implements", "represents"]), "none");
assert.equal(edgeWeight([]), "none");

// Every relationship type is classified deliberately, not by falling through.
{
  const undrawn = RELATIONSHIP_TYPES.filter((t) => edgeWeight([t]) === "none");
  assert.deepEqual([...undrawn].sort(), ["contains", "implements", "represents"]);
}

// One footprint for everything but the pills, so the layout estimate is the truth.
assert.deepEqual(footprint("service"), { w: 220, h: 120 });
assert.deepEqual(footprint("db_table"), { w: 220, h: 120 });
assert.deepEqual(footprint("db_column"), { w: 132, h: 34 });
assert.deepEqual(footprint("config"), { w: 132, h: 34 });
for (const type of ONTOLOGY_TYPES) {
  const f = footprint(type);
  assert.ok(f.w > 0 && f.h > 0, `${type} has no footprint`);
}

console.log("marks.check ok");
