// npx esbuild src/services/world/capacity.check.ts --bundle --platform=node --outfile=/tmp/cap.cjs && node /tmp/cap.cjs
import assert from "node:assert/strict";
import { HEX_SLOTS, LAND_TYPES, anchor, cost, footprint, freeStart } from "./capacity";
import { ONTOLOGY_TYPES } from "../ontology/types";

// Every type weighs something, and nothing weighs more than a whole parcel.
for (const type of ONTOLOGY_TYPES) {
  const weight = cost(type);
  assert.ok(weight >= 1 && weight <= HEX_SLOTS, `${type} weighs ${weight}`);
}

// The things that read as a place are heavier than the things that stand on it.
assert.ok(cost("db_table") > cost("db_column"), "a table outweighs a column");
assert.ok(cost("db_table") > cost("variable"));
assert.ok(cost("function") > cost("variable"), "a function outweighs a local");
assert.ok(cost("external_vendor") >= 4, "a vendor dominates the parcel it lands on");
for (const type of LAND_TYPES) assert.equal(cost(type), HEX_SLOTS);

// ---- Capacity is finite and contiguous ----

const empty = () => new Array<boolean>(HEX_SLOTS).fill(false);

assert.equal(freeStart(empty(), 6), 0);
assert.equal(freeStart(empty(), 7), -1, "nothing may exceed a parcel");
const half = empty();
half[0] = true;
half[1] = true;
assert.equal(freeStart(half, 3), 2);
assert.equal(freeStart(half, 5), -1, "capacity really does run out");
const fragmented = empty();
fragmented[2] = true;
assert.equal(freeStart(fragmented, 2), 0, "the first run that fits wins");
assert.equal(freeStart(fragmented, 3), 3, "and a run must be contiguous, not scavenged");
assert.equal(freeStart(new Array<boolean>(HEX_SLOTS).fill(true), 1), -1);

// ---- Nothing standing on one parcel overlaps anything else on it ----

const SIZE = 46;

// Anchors are fixed and evenly spread, so a structure never drifts inside its own tile.
for (let i = 0; i < HEX_SLOTS; i++) {
  const a = anchor(i, SIZE);
  const b = anchor((i + 1) % HEX_SLOTS, SIZE);
  assert.ok(Math.hypot(a.x, a.y) > 0, "an anchor is off centre");
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > SIZE * 0.35, "anchors are spread round the tile");
}
assert.deepEqual(anchor(0, SIZE), anchor(HEX_SLOTS, SIZE), "slots wrap, so a slot is one place");

// Walk every way six units can be split, and check the drawn footprints clear each other.
const splits: number[][] = [];
const walk = (left: number, run: number[]) => {
  if (!left) return splits.push(run);
  for (let w = 1; w <= left; w++) walk(left - w, [...run, w]);
};
walk(HEX_SLOTS, []);
assert.ok(splits.length > 20, `only ${splits.length} arrangements tried`);

for (const split of splits) {
  const drawn: Array<{ x: number; y: number; r: number }> = [];
  let slot = 0;
  for (const weight of split) {
    const { at, radius } = footprint(slot, weight, SIZE);
    drawn.push({ x: at.x, y: at.y, r: radius });
    slot += weight;
  }
  // A single occupant taking the whole tile is the middle of it, and has no neighbours.
  for (let i = 0; i < drawn.length; i++)
    for (let j = i + 1; j < drawn.length; j++) {
      const a = drawn[i];
      const b = drawn[j];
      const gap = Math.hypot(a.x - b.x, a.y - b.y);
      assert.ok(
        gap >= a.r + b.r - 0.5,
        `[${split.join("+")}] two occupants overlap by ${(a.r + b.r - gap).toFixed(1)}`,
      );
    }
  // And none of them spills out of the parcel: the inradius of a hex is size*√3/2.
  for (const d of drawn)
    assert.ok(
      Math.hypot(d.x, d.y) + d.r <= SIZE * 0.867 + 0.5,
      `[${split.join("+")}] an occupant overruns the tile`,
    );
}

// Weight is visible: a heavier thing is drawn larger, always.
for (let w = 1; w < HEX_SLOTS; w++)
  assert.ok(
    footprint(0, w + 1, SIZE).radius > footprint(0, w, SIZE).radius,
    `weight ${w + 1} is not drawn larger than ${w}`,
  );

console.log("capacity.check ok");
