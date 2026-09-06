// npx esbuild src/services/world/hex.check.ts --bundle --platform=node --outfile=/tmp/hex.cjs && node /tmp/hex.cjs
import assert from "node:assert/strict";
import {
  DIRECTIONS,
  add,
  corners,
  distance,
  edgeIndex,
  key,
  line,
  neighbors,
  parseKey,
  ring,
  spiral,
  toPixel,
  fromPixel,} from "./hex";

const O = { q: 0, r: 0 };

assert.equal(key({ q: 2, r: -3 }), "2,-3");
assert.deepEqual(parseKey("2,-3"), { q: 2, r: -3 });

// Every direction is a neighbour, and no two of them are the same hex.
assert.equal(new Set(DIRECTIONS.map(key)).size, 6);
for (const d of DIRECTIONS) assert.equal(distance(O, d), 1);

assert.equal(distance(O, { q: 3, r: 0 }), 3);
assert.equal(distance({ q: 1, r: -1 }, { q: -1, r: 1 }), 2);
assert.equal(neighbors(O).length, 6);

// The edge index is what a border and a route both address a side by.
for (let i = 0; i < 6; i++) assert.equal(edgeIndex(O, DIRECTIONS[i]), i);
assert.equal(edgeIndex(O, { q: 5, r: 5 }), -1, "a far hex shares no side");

// A ring of radius n holds 6n hexes, all exactly n away.
for (let r = 1; r <= 4; r++) {
  const hexes = ring(O, r);
  assert.equal(hexes.length, 6 * r);
  assert.equal(new Set(hexes.map(key)).size, 6 * r, "a ring never repeats a hex");
  for (const h of hexes) assert.equal(distance(O, h), r);
}
assert.deepEqual(ring(O, 0), [O]);

// The spiral is the growth order, so it must be complete, unique and nearest-first.
const sp = spiral(O, 3);
assert.equal(sp.length, 1 + 6 + 12 + 18);
assert.equal(new Set(sp.map(key)).size, sp.length);
for (let i = 1; i < sp.length; i++)
  assert.ok(distance(O, sp[i]) >= distance(O, sp[i - 1]), "the spiral never steps back inward");

// Geometry: neighbouring centres sit exactly one tile apart, and a hex has six corners
// all one radius from its centre.
const size = 40;
const centre = toPixel(O, size);
for (const d of DIRECTIONS) {
  const p = toPixel(d, size);
  const gap = Math.hypot(p.x - centre.x, p.y - centre.y);
  assert.ok(Math.abs(gap - Math.sqrt(3) * size) < 1e-9, `neighbour gap ${gap}`);
}
const cs = corners(O, size);
assert.equal(cs.length, 6);
for (const c of cs) assert.ok(Math.abs(Math.hypot(c.x, c.y) - size) < 1e-9);

// A route is a chain of real neighbours from one end to the other, with no gaps: that
// is what lets it be drawn as a road over tiles.
for (const target of [{ q: 4, r: -2 }, { q: -3, r: 5 }, { q: 0, r: 6 }, { q: 7, r: 0 }]) {
  const path = line(O, target);
  assert.deepEqual(path[0], O);
  assert.deepEqual(path[path.length - 1], target);
  assert.equal(path.length, distance(O, target) + 1);
  for (let i = 1; i < path.length; i++)
    assert.equal(distance(path[i - 1], path[i]), 1, "a road never jumps a tile");
}
assert.deepEqual(line(O, O), [O]);

// Same input, same world: nothing here may depend on order or on a seed.
assert.deepEqual(line(O, { q: 4, r: -2 }), line(O, { q: 4, r: -2 }));
assert.deepEqual(spiral(add(O, { q: 2, r: 2 }), 2), spiral({ q: 2, r: 2 }, 2));



// A pointer lands where the tile is drawn: round-trip every hex near the origin.
for (const hex of spiral({ q: 0, r: 0 }, 3)) {
  assert.deepEqual(fromPixel(toPixel(hex, 46), 46), hex, `${key(hex)} does not round-trip`);
  const off = toPixel(hex, 46);
  assert.deepEqual(fromPixel({ x: off.x + 12, y: off.y - 9 }, 46), hex, "a point inside the tile is that tile");
}


// ---- A side and the neighbour it faces are the same line ----

// Borders, gates and doors are all addressed by a direction index and drawn from a corner
// pair. If the winding does not line up with DIRECTIONS, four of the six sides are drawn
// on the wrong edge and a region's outline comes out half missing.
for (const hex of [{ q: 0, r: 0 }, { q: 3, r: -2 }, { q: -4, r: 5 }]) {
  const pts = corners(hex, 96);
  const here = toPixel(hex, 96);
  for (let side = 0; side < 6; side++) {
    const neighbour = toPixel(add(hex, DIRECTIONS[side]), 96);
    const a = pts[side];
    const b = pts[(side + 1) % 6];
    const edge = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const between = { x: (here.x + neighbour.x) / 2, y: (here.y + neighbour.y) / 2 };
    assert.ok(
      Math.hypot(edge.x - between.x, edge.y - between.y) < 1e-6,
      `side ${side} of ${key(hex)} is not the line it shares with the neighbour that way`,
    );
    // And the two parcels agree on where that line is, from either side of it.
    const mirror = corners(add(hex, DIRECTIONS[side]), 96);
    const back = (side + 3) % 6;
    const theirs = {
      x: (mirror[back].x + mirror[(back + 1) % 6].x) / 2,
      y: (mirror[back].y + mirror[(back + 1) % 6].y) / 2,
    };
    assert.ok(
      Math.hypot(edge.x - theirs.x, edge.y - theirs.y) < 1e-6,
      `${key(hex)} and its neighbour disagree about where side ${side} falls`,
    );
  }
}

console.log("hex.check ok");
