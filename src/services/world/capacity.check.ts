// npx esbuild src/services/world/capacity.check.ts --bundle --platform=node --outfile=/tmp/cap.cjs && node /tmp/cap.cjs
import assert from "node:assert/strict";
import {
  ANCHOR_RADIUS,
  CENTRE,
  MIN_GAP,
  SAFE_MARGIN,
  HEX_SLOTS,
  LAND_TYPES,
  RING_SLOTS,
  SATELLITE_RADIUS,
  anchor,
  cost,
  footprint,
  isRim,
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

// ---- One anchor, six satellites ----

assert.equal(HEX_SLOTS, RING_SLOTS + 1, "a parcel is a middle and a rim");
assert.ok(!isRim(CENTRE), "the middle is not the rim");
for (let slot = 1; slot <= RING_SLOTS; slot++) assert.ok(isRim(slot), `${slot} is a rim place`);

// The anchor is drawn substantially larger than what stands around it. This is the whole
// mechanism by which a hex has a subject at all.
assert.ok(
  ANCHOR_RADIUS >= SATELLITE_RADIUS * 1.8,
  `an anchor is only ${(ANCHOR_RADIUS / SATELLITE_RADIUS).toFixed(2)} times a satellite`,
);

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

// A full site -- the anchor and all six satellites -- is now the arrangement to check,
// because it is the one the model actually produces. Every place is occupied, so if this
// clears, everything sparser does too.
const INRADIUS = (SIZE * Math.sqrt(3)) / 2;
const full = Array.from({ length: HEX_SLOTS }, (_, slot) => {
  const { at, radius } = footprint(slot, SIZE);
  return { x: at.x, y: at.y, r: radius, slot };
});

for (let i = 0; i < full.length; i++) {
  const a = full[i];
  assert.ok(
    Math.hypot(a.x, a.y) + a.r + SAFE_MARGIN * SIZE <= INRADIUS,
    `slot ${a.slot} reaches the edge of the tile`,
  );
  for (let j = i + 1; j < full.length; j++) {
    const b = full[j];
    const gap = Math.hypot(a.x - b.x, a.y - b.y);
    assert.ok(
      gap >= a.r + b.r + MIN_GAP * SIZE,
      `slots ${a.slot} and ${b.slot} stand ${(gap - a.r - b.r).toFixed(1)} apart`,
    );
  }
}

// The subject of a parcel is drawn larger than everything explaining it.
for (let slot = 1; slot <= RING_SLOTS; slot++)
  assert.ok(
    footprint(CENTRE, SIZE).radius > footprint(slot, SIZE).radius * 1.8,
    `slot ${slot} is drawn nearly as large as the anchor it orbits`,
  );

// One parcel at full occupancy, measured in screen pixels at the size the map rests at:
// a site of seven has to be comfortable before a world of them can be.
const REST_PX = 220 / Math.sqrt(3);
const dense = Array.from({ length: HEX_SLOTS }, (_, slot) => {
  const { at, radius } = footprint(slot, REST_PX);
  return { ...at, r: radius, slot };
});
for (const a of dense) {
  assert.ok(a.r * 2 >= 28, `slot ${a.slot} draws only ${(a.r * 2).toFixed(0)}px across`);
  for (const b of dense) {
    if (a === b) continue;
    const gap = Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
    assert.ok(gap >= 18, `slots ${a.slot} and ${b.slot} stand ${gap.toFixed(0)}px apart`);
  }
}
assert.ok(
  footprint(CENTRE, REST_PX).radius * 2 >= 60,
  "an anchor on a resting tile is smaller than 60px across",
);

console.log("capacity.check ok");
