// npx esbuild src/services/ontology/hull.check.ts --bundle --platform=node --outfile=/tmp/hull.cjs && node /tmp/hull.cjs
import assert from "node:assert/strict";
import { hullPath, inflatedHull, roundedRect, type Point, type Rect } from "./hull";

const rect = (x: number, y: number, w = 220, h = 120): Rect => ({ x, y, w, h });
const INFLATE = 26;

// Nothing to trace.
assert.equal(hullPath([], INFLATE), "");

// One card and two cards have no shape worth tracing; a rounded rect is the honest
// answer rather than a degenerate spline.
{
  const one = hullPath([rect(0, 0)], INFLATE);
  assert.ok(one.startsWith("M"), "must be a path");
  assert.ok(one.includes("A"), "one card should take the rounded-rect fallback");
  const two = hullPath([rect(0, 0), rect(400, 0)], INFLATE);
  assert.ok(two.includes("A"), "two cards should take the rounded-rect fallback");
}

// Three or more spread cards get a real traced boundary.
{
  const d = hullPath([rect(0, 0), rect(400, 40), rect(120, 320)], INFLATE);
  assert.ok(d.startsWith("M "), "starts with a move");
  assert.ok(d.endsWith("Z"), "closes");
  assert.ok(d.includes("C"), "a territory is curved, not a polygon");
  assert.ok(!d.includes("NaN"), "no NaN in the path");
}

// The boundary clears every card by exactly the inflation, on every side.
{
  const rects = [rect(0, 0), rect(400, 40), rect(120, 320), rect(600, 300)];
  const hull = inflatedHull(rects, INFLATE);
  const xs = hull.map((p) => p.x);
  const ys = hull.map((p) => p.y);
  const left = Math.min(...rects.map((r) => r.x));
  const top = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  assert.equal(Math.min(...xs), left - INFLATE);
  assert.equal(Math.min(...ys), top - INFLATE);
  assert.equal(Math.max(...xs), right + INFLATE);
  assert.equal(Math.max(...ys), bottom + INFLATE);
}

// Every card is inside the boundary that is supposed to contain it.
{
  const rects = [rect(0, 0), rect(400, 40), rect(120, 320), rect(600, 300), rect(300, 160)];
  const hull = inflatedHull(rects, INFLATE);
  for (const r of rects)
    for (const corner of [
      { x: r.x, y: r.y },
      { x: r.x + r.w, y: r.y },
      { x: r.x + r.w, y: r.y + r.h },
      { x: r.x, y: r.y + r.h },
    ])
      assert.ok(inside(hull, corner), `corner ${corner.x},${corner.y} escaped the hull`);
}

// Order of arrival must not change the territory: the map has to be stable between
// runs, and nothing upstream guarantees an order.
{
  const rects = [rect(0, 0), rect(400, 40), rect(120, 320), rect(600, 300)];
  const forward = hullPath(rects, INFLATE);
  const backward = hullPath([...rects].reverse(), INFLATE);
  const shuffled = hullPath([rects[2], rects[0], rects[3], rects[1]], INFLATE);
  assert.equal(forward, backward);
  assert.equal(forward, shuffled);
}

// A straight run of cards still has area -- cards are not points -- so it gets a
// real traced boundary, just a long thin one.
{
  const d = hullPath([rect(0, 0), rect(400, 0), rect(800, 0)], INFLATE);
  assert.ok(d.includes("C"), "a row of cards is still a territory");
  const hull = inflatedHull([rect(0, 0), rect(400, 0), rect(800, 0)], INFLATE);
  assert.equal(Math.max(...hull.map((p) => p.y)) - Math.min(...hull.map((p) => p.y)), 120 + INFLATE * 2);
}

// Genuinely degenerate input (no area at all) falls back rather than emitting a
// spline through two points.
{
  const flat = [
    { x: 0, y: 0, w: 0, h: 0 },
    { x: 100, y: 0, w: 0, h: 0 },
    { x: 200, y: 0, w: 0, h: 0 },
  ];
  const d = hullPath(flat, 0);
  assert.ok(d.includes("A"), "no area means the rounded-rect fallback");
}

// Two territories a region-gap apart never touch.
{
  const GAP = 120;
  const left = inflatedHull([rect(0, 0), rect(240, 0), rect(120, 200)], INFLATE);
  const right = inflatedHull(
    [rect(460 + GAP, 0), rect(700 + GAP, 0), rect(580 + GAP, 200)],
    INFLATE,
  );
  const leftMax = Math.max(...left.map((p) => p.x));
  const rightMin = Math.min(...right.map((p) => p.x));
  assert.ok(leftMax < rightMin, `territories overlap: ${leftMax} >= ${rightMin}`);
}

// The fallback is a real rounded rect and never inverts on a thin box.
{
  const d = roundedRect({ x: 0, y: 0, w: 30, h: 400 }, 28);
  assert.ok(!d.includes("-"), "a radius wider than the box must be clamped");
}

function inside(polygon: Point[], point: Point): boolean {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x)
      hit = !hit;
  }
  return hit;
}

console.log("hull.check ok");
