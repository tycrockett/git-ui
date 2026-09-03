// npx esbuild src/services/ontology/nest.check.ts --bundle --platform=node --outfile=/tmp/nest.cjs && node /tmp/nest.cjs
import assert from "node:assert/strict";
import type { Edge, Node } from "@xyflow/react";
import { CARD_HEIGHT, CARD_WIDTH, layoutNested } from "./nest";

const node = (id: string, parentId?: string, measured?: { width: number; height: number }): Node => ({
  id,
  position: { x: 0, y: 0 },
  data: {},
  ...(parentId ? { parentId } : {}),
  ...(measured ? { measured } : {}),
});

const edge = (source: string, target: string): Edge => ({ id: `${source}->${target}`, source, target });

const out = layoutNested(
  [
    node("domain"),
    node("intake", "domain"),
    node("submission", "domain"),
    node("worker", "submission", { width: 220, height: 90 }),
    node("db", "submission", { width: 220, height: 140 }),
    node("loose"),
  ],
  [edge("intake", "submission"), edge("worker", "db")],
);

const at = (id: string) => out.find((n) => n.id === id)!;
const box = (id: string) => ({
  w: at(id).width as number,
  h: at(id).height as number,
});

// A parent must precede its children, or React Flow drops them.
const order = out.map((n) => n.id);
assert.ok(order.indexOf("domain") < order.indexOf("submission"));
assert.ok(order.indexOf("submission") < order.indexOf("worker"));

// A box is sized from what it holds, and what it holds sits inside it.
assert.ok(box("submission").w >= 220 + 18, `too narrow: ${box("submission").w}`);
assert.ok(box("submission").h >= 90 + 140, `too short: ${box("submission").h}`);
for (const id of ["worker", "db"]) {
  const child = at(id);
  const size = id === "worker" ? { w: 220, h: 90 } : { w: 220, h: 140 };
  assert.ok(child.position.x >= 0 && child.position.y > 0, `${id} sits at the origin`);
  assert.ok(child.position.x + size.w <= box("submission").w, `${id} overflows its box`);
  assert.ok(child.position.y + size.h <= box("submission").h, `${id} overflows its box`);
}
// Room for the title bar above the first child.
assert.ok(Math.min(at("worker").position.y, at("db").position.y) >= 38);

// Boxes nest: the domain is sized from the two containers it holds.
assert.ok(box("domain").w >= box("submission").w);
assert.ok(box("domain").h >= box("submission").h);

// Two children of one box do not overlap.
const a = { ...at("worker").position, h: 90 };
const b = { ...at("db").position, h: 140 };
assert.ok(a.y + a.h <= b.y || b.y + b.h <= a.y || Math.abs(a.x - b.x) >= 220, "cards overlap");

// A node with nothing under it and no measurement falls back to the card size.
assert.equal(at("loose").width, undefined, "a leaf carries no box size");
assert.equal(CARD_WIDTH, 220);
assert.equal(CARD_HEIGHT, 120);

// An empty graph lays out to nothing rather than throwing.
assert.deepEqual(layoutNested([], []), []);

// A box that grew past the size it was last drawn at must be ranked at the new one, or
// it is laid straight over the sibling beside it.
const stale = layoutNested(
  [
    node("root"),
    node("wide", "root", { width: 60, height: 40 }),
    node("a", "wide", { width: 400, height: 300 }),
    node("beside", "root", { width: 200, height: 90 }),
  ],
  [],
);
const grown = stale.find((n) => n.id === "wide")!;
const sibling = stale.find((n) => n.id === "beside")!;
const w = grown.width as number;
const h = grown.height as number;
assert.ok(w >= 400, `the box has to carry its real width, got ${w}`);
assert.equal((grown.measured as { width: number }).width, w, "and rank on it");
const apart =
  sibling.position.x >= grown.position.x + w ||
  grown.position.x >= sibling.position.x + 200 ||
  sibling.position.y >= grown.position.y + h ||
  grown.position.y >= sibling.position.y + 90;
assert.ok(apart, "a grown box must not be laid on top of its sibling");

// A district that empties out on a zoom out must not keep the footprint it had when it
// was full.
const emptied = layoutNested(
  [
    { ...node("root"), style: { width: 900, height: 700 } },
    { ...node("was-full", "root", { width: 900, height: 700 }), style: { width: 900, height: 700 } },
  ],
  [],
);
const shrunk = emptied.find((n) => n.id === "was-full")!;
assert.ok(
  (shrunk.style?.height ?? 0) === undefined || !shrunk.style?.height,
  "an emptied box drops the height it was drawn at",
);
assert.equal(shrunk.measured, undefined, "and the measurement taken from it");

console.log("nest.check ok");
