// npx esbuild src/services/world/capacity.check.ts --bundle --platform=node --outfile=/tmp/cap.cjs && node /tmp/cap.cjs
import assert from "node:assert/strict";
import {
  CENTRE,
  MIN_GAP,
  SAFE_MARGIN,
  HEX_SLOTS,
  LAND_TYPES,
  RING_SLOTS,
  anchor,
  cost,
  footprint,
  freeStart,
  isDominant,
  reserve,
} from "./capacity";
import { ONTOLOGY_TYPES } from "../ontology/types";

// Every type weighs something, and nothing weighs more than a whole parcel.
for (const type of ONTOLOGY_TYPES) {
  const weight = cost(type);
  assert.ok(weight >= 1 && weight <= HEX_SLOTS, `${type} weighs ${weight}`);
}

// The things that read as a place are heavier than the things that stand on it.
assert.ok(cost("db_table") > cost("db_column"), "a table outweighs a column");
assert.ok(cost("function") > cost("variable"), "a function outweighs a local");
assert.ok(cost("external_vendor") >= 4, "a vendor dominates the parcel it lands on");
for (const type of LAND_TYPES) assert.equal(cost(type), HEX_SLOTS);

// What takes the middle of a tile is what deserves to be seen first.
for (const type of ["db_table", "queue", "external_vendor", "ui_surface"] as const)
  assert.ok(isDominant(type), `${type} should hold the middle`);
for (const type of ["variable", "db_column", "function", "config"] as const)
  assert.ok(!isDominant(type), `${type} should stay on the rim`);

// ---- Seven standing places, and no improvising ----

const empty = () => new Array<boolean>(HEX_SLOTS).fill(false);

assert.deepEqual(reserve(CENTRE, 1), [0]);
assert.deepEqual(reserve(CENTRE, 3), [0, 1, 2], "the middle spills into the rim beside it");
assert.deepEqual(reserve(CENTRE, HEX_SLOTS), [0, 1, 2, 3, 4, 5, 6]);
assert.equal(reserve(CENTRE, HEX_SLOTS + 1), null, "nothing may exceed a parcel");
assert.deepEqual(reserve(1, 2), [1, 2]);
assert.deepEqual(reserve(5, 3), [5, 6, 1], "the rim wraps");
assert.equal(reserve(1, HEX_SLOTS), null, "a rim run may not take more than the rim");
assert.equal(reserve(9, 1), null);
assert.equal(reserve(1, 0), null);

// A dominant thing asks for the middle; everything else keeps out of it.
assert.equal(freeStart(empty(), 3, true), CENTRE);
assert.equal(freeStart(empty(), 1, false), 1, "a small thing takes the rim first");
const middleTaken = empty();
middleTaken[CENTRE] = true;
assert.equal(freeStart(middleTaken, 2, true), 1, "and settles for the rim when the middle is gone");

// Capacity really does run out.
assert.equal(freeStart(new Array<boolean>(HEX_SLOTS).fill(true), 1, false), -1);
const rimFull = empty();
for (let i = 1; i <= RING_SLOTS; i++) rimFull[i] = true;
assert.equal(freeStart(rimFull, 1, false), CENTRE, "the last free place is still a place");
assert.equal(freeStart(rimFull, 2, false), -1);

// A run has to be contiguous, not scavenged from gaps.
const gapped = empty();
gapped[2] = true;
assert.equal(freeStart(gapped, 3, false), 3);
assert.equal(freeStart(gapped, RING_SLOTS, false), -1);

// ---- Nothing standing on one parcel overlaps anything else on it ----

const SIZE = 46;

assert.deepEqual(anchor(CENTRE, SIZE), { x: 0, y: 0 }, "the middle is the middle");
for (let i = 1; i <= RING_SLOTS; i++) {
  const a = anchor(i, SIZE);
  const b = anchor((i % RING_SLOTS) + 1, SIZE);
  assert.ok(Math.hypot(a.x, a.y) > SIZE * 0.4, "a rim place is off centre");
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > SIZE * 0.4, "rim places are spread round the tile");
}
assert.deepEqual(anchor(1, SIZE), anchor(1 + RING_SLOTS * 2, SIZE), "rim places wrap");

// Walk every arrangement the seven places allow, and check the drawn footprints clear
// each other and stay inside the parcel.
const arrangements: Array<Array<{ start: number; weight: number }>> = [];
const walk = (taken: boolean[], run: Array<{ start: number; weight: number }>, depth: number) => {
  arrangements.push(run);
  if (depth >= 4) return;
  for (let weight = 1; weight <= HEX_SLOTS; weight++)
    for (const dominant of [true, false]) {
      const start = freeStart(taken, weight, dominant);
      if (start < 0) continue;
      const slots = reserve(start, weight)!;
      if (run.some((r) => r.start === start && r.weight === weight)) continue;
      const next = taken.slice();
      for (const slot of slots) next[slot] = true;
      walk(next, [...run, { start, weight }], depth + 1);
    }
};
walk(empty(), [], 0);
assert.ok(arrangements.length > 40, `only ${arrangements.length} arrangements tried`);

const INRADIUS = SIZE * Math.sqrt(3) / 2;
for (const run of arrangements) {
  const drawn = run.map(({ start, weight }) => {
    const { at, radius } = footprint(start, weight, SIZE);
    return { x: at.x, y: at.y, r: radius, start, weight };
  });
  for (let i = 0; i < drawn.length; i++) {
    const a = drawn[i];
    assert.ok(
      Math.hypot(a.x, a.y) + a.r + SAFE_MARGIN * SIZE <= INRADIUS + 0.5,
      `slot ${a.start} weight ${a.weight} reaches the edge of the tile`,
    );
    for (let j = i + 1; j < drawn.length; j++) {
      const b = drawn[j];
      const gap = Math.hypot(a.x - b.x, a.y - b.y);
      assert.ok(
        gap >= a.r + b.r + MIN_GAP * SIZE - 0.5,
        `${a.start}/${a.weight} and ${b.start}/${b.weight} stand ${(gap - a.r - b.r).toFixed(1)} apart`,
      );
    }
  }
}

// Weight is visible: what holds more of the parcel is drawn larger.
for (let w = 1; w < HEX_SLOTS; w++)
  assert.ok(
    footprint(CENTRE, w + 1, SIZE).radius >= footprint(CENTRE, w, SIZE).radius,
    `weight ${w + 1} is not drawn at least as large as ${w}`,
  );
assert.ok(
  footprint(CENTRE, 3, SIZE).radius > footprint(1, 1, SIZE).radius,
  "a table in the middle outweighs a variable on the rim",
);

// One parcel at full occupancy, measured in screen pixels at the size the map rests at:
// a settlement of six has to be comfortable before a world of them can be.
const REST_PX = 220 / Math.sqrt(3);
const dense = [
  { start: CENTRE, weight: 3 },
  { start: 3, weight: 2 },
  { start: 5, weight: 1 },
  { start: 6, weight: 1 },
];
const drawnDense = dense.map(({ start, weight }) => {
  const { at, radius } = footprint(start, weight, REST_PX);
  return { ...at, r: radius, start };
});
for (const a of drawnDense) {
  assert.ok(a.r * 2 >= 28, `slot ${a.start} draws only ${(a.r * 2).toFixed(0)}px across`);
  for (const b of drawnDense) {
    if (a === b) continue;
    const gap = Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
    assert.ok(gap >= 18, `slots ${a.start} and ${b.start} stand ${gap.toFixed(0)}px apart`);
  }
}
assert.ok(
  footprint(CENTRE, 3, REST_PX).radius * 2 >= 60,
  "a landmark on a resting tile is smaller than 60px across",
);

console.log("capacity.check ok");
