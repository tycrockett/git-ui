// npx esbuild src/services/ontology/nest.check.ts --bundle --platform=node --outfile=/tmp/nest.cjs && node /tmp/nest.cjs
import assert from "node:assert/strict";
import type { Node } from "@xyflow/react";
import { CARD_HEIGHT, CARD_WIDTH, REGION_GAP, INFLATE, layoutWorld, sequential } from "./nest";
import { inflatedHull } from "./hull";
import type { ViewEdge } from "./graphView";
import type { Role } from "./role";
import type { RelationshipType } from "./types";

const card = (id: string, parentId?: string, w = CARD_WIDTH, h = CARD_HEIGHT): Node => ({
  id,
  type: "boltNode",
  position: { x: 0, y: 0 },
  data: {},
  measured: { width: w, height: h },
  ...(parentId ? { parentId } : {}),
});

const region = (id: string, parentId?: string, w?: number, h?: number): Node => ({
  id,
  type: "boltContainer",
  position: { x: 0, y: 0 },
  data: {},
  ...(w && h ? { measured: { width: w, height: h } } : {}),
  ...(parentId ? { parentId } : {}),
});

const link = (source: string, target: string, ...types: RelationshipType[]): ViewEdge => ({
  id: `${source}|${target}`,
  source,
  target,
  types: types.length ? types : ["calls"],
  state: "discovered",
  count: 1,
  relationshipIds: [],
});

const roles = (map: Record<string, Role | "mixed">) => (id: string) => map[id] ?? "compute";
const at = (out: Node[], id: string) => out.find((n) => n.id === id)!.position;
const sizeOf = (out: Node[], id: string) => {
  const n = out.find((node) => node.id === id)!;
  return {
    w: n.measured?.width ?? (typeof n.width === "number" ? n.width : CARD_WIDTH),
    h: n.measured?.height ?? (typeof n.height === "number" ? n.height : CARD_HEIGHT),
  };
};

// Nothing in, nothing out, no throw.
{
  const world = layoutWorld([], [], roles({}));
  assert.deepEqual(world.nodes, []);
  assert.deepEqual(world.hulls, {});
}

// Parents must precede their children in the array React Flow is handed.
{
  const nodes = [card("a", "box"), region("box"), card("b", "box")];
  const world = layoutWorld(nodes, [], roles({}));
  const order = world.nodes.map((n) => n.id);
  assert.ok(order.indexOf("box") < order.indexOf("a"), "parent must come first");
  assert.ok(order.indexOf("box") < order.indexOf("b"));
}

// A box is sized from what it holds, holds it inside, and leaves room for its header.
{
  const nodes = [region("box"), card("a", "box"), card("b", "box")];
  const world = layoutWorld(nodes, [], roles({}));
  const box = world.nodes.find((n) => n.id === "box")!;
  const boxW = box.width as number;
  const boxH = box.height as number;
  for (const id of ["a", "b"]) {
    const p = at(world.nodes, id);
    const s = sizeOf(world.nodes, id);
    assert.ok(p.x >= 0 && p.y > 0, `${id} must sit inside its box`);
    assert.ok(p.y >= 60, `${id} must clear the region header`);
    assert.ok(p.x + s.w <= boxW && p.y + s.h <= boxH, `${id} overflows its box`);
  }
  assert.equal(box.style?.width, boxW, "style and width must agree for React Flow");
}

// THE COMPASS. This is the whole point: role decides geography, identically in
// every region of every model.
{
  const map: Record<string, Role | "mixed"> = {
    cron: "automation",
    screen: "surface",
    inbox: "edge",
    engine: "compute",
    rule: "policy",
    table: "data",
    noun: "concept",
  };
  const nodes = [region("box"), ...Object.keys(map).map((id) => card(id, "box"))];
  // inbox takes traffic from beyond the region, so it is an inbox and sits west.
  const world = layoutWorld(nodes, [link("beyond", "inbox", "routes_to")], roles(map));
  const p = (id: string) => at(world.nodes, id);

  assert.ok(p("cron").y < p("engine").y, "automation is north of compute");
  assert.ok(p("screen").y < p("engine").y, "surface is north of compute");
  assert.ok(p("table").y > p("engine").y, "data is south of compute");
  assert.ok(p("noun").y > p("engine").y, "concept is south of compute");
  assert.ok(p("rule").x > p("engine").x, "policy sits east of the code it governs");
  assert.ok(p("inbox").x < p("engine").x, "an inbox sits west of compute");
}

// An outbound gateway faces the other way.
{
  const map: Record<string, Role | "mixed"> = { out: "edge", engine: "compute" };
  const nodes = [region("box"), card("out", "box"), card("engine", "box")];
  const world = layoutWorld(nodes, [link("out", "beyond", "integrates_with")], roles(map));
  assert.ok(at(world.nodes, "out").x > at(world.nodes, "engine").x, "a way out sits east");
}

// A vendor sits inside the container's rect but outside its territory.
{
  const map: Record<string, Role | "mixed"> = {
    vendor: "outside",
    engine: "compute",
    other: "compute",
    table: "data",
  };
  const nodes = [region("box"), ...Object.keys(map).map((id) => card(id, "box"))];
  const world = layoutWorld(nodes, [link("vendor", "engine", "sends")], roles(map));
  const box = world.nodes.find((n) => n.id === "box")!;

  const p = at(world.nodes, "vendor");
  const s = sizeOf(world.nodes, "vendor");
  assert.ok(p.x >= 0 && p.y >= 0, "vendor stays inside the container rect");
  assert.ok(p.x + s.w <= (box.width as number), "vendor stays inside the container rect");

  const territory = ["engine", "other", "table"].map((id) => ({ ...at(world.nodes, id), ...sizeOf(world.nodes, id) }));
  const polygon = inflatedHull(territory, INFLATE);
  const centre = { x: p.x + s.w / 2, y: p.y + s.h / 2 };
  assert.ok(!inside(polygon, centre), "vendor must sit outside the territory it feeds");

  // It sends into the region, so it is upstream and belongs on the west rim.
  assert.ok(p.x < at(world.nodes, "engine").x, "an upstream vendor sits west");
}

// A vendor the region reaches out to is downstream, and sits on the other rim.
{
  const map: Record<string, Role | "mixed"> = { vendor: "outside", engine: "compute", other: "compute" };
  const nodes = [region("box"), ...Object.keys(map).map((id) => card(id, "box"))];
  const world = layoutWorld(nodes, [link("engine", "vendor", "integrates_with")], roles(map));
  assert.ok(at(world.nodes, "vendor").x > at(world.nodes, "engine").x, "a downstream vendor sits east");
}

// Cells do not overlap each other.
{
  const map: Record<string, Role | "mixed"> = {
    cron: "automation", screen: "surface", inbox: "edge",
    e1: "compute", e2: "compute", rule: "policy",
    t1: "data", t2: "data", noun: "concept",
  };
  const nodes = [region("box"), ...Object.keys(map).map((id) => card(id, "box"))];
  const world = layoutWorld(nodes, [], roles(map));
  const ids = Object.keys(map);
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = { ...at(world.nodes, ids[i]), ...sizeOf(world.nodes, ids[i]) };
      const b = { ...at(world.nodes, ids[j]), ...sizeOf(world.nodes, ids[j]) };
      const hits = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      assert.ok(!hits, `${ids[i]} overlaps ${ids[j]}`);
    }
  }
}

// THE TOWER REGRESSION GUARD. Seven regions in a seven-rank chain used to render as
// seven storeys. They must wrap into a continent instead.
{
  const ids = ["r1", "r2", "r3", "r4", "r5", "r6", "r7"];
  const nodes = ids.map((id) => region(id, undefined, 600, 500));
  const edges = ids.slice(0, -1).map((id, i) => link(id, ids[i + 1], "routes_to"));
  const world = layoutWorld(nodes, edges, roles({}));
  const rows = new Set(ids.map((id) => at(world.nodes, id).y));
  assert.equal(rows.size, 3, `expected 3 rows, got ${rows.size}`);
  // And the chain still reads left to right within a row.
  assert.ok(at(world.nodes, "r1").x < at(world.nodes, "r2").x, "rank runs west to east");
}

// Sibling regions never touch, whatever their hulls do.
{
  assert.ok(REGION_GAP > 2 * INFLATE, "a gap narrower than two inflations lets hulls merge");
}

// Determinism: the same model always draws the same map.
{
  const map: Record<string, Role | "mixed"> = { a: "compute", b: "data", c: "edge", d: "policy" };
  const nodes = [region("box"), ...Object.keys(map).map((id) => card(id, "box"))];
  const edges = [link("a", "b", "writes"), link("c", "a", "routes_to")];
  const one = layoutWorld(nodes, edges, roles(map));
  const two = layoutWorld(nodes, edges, roles(map));
  assert.deepEqual(
    one.nodes.map((n) => [n.id, n.position]),
    two.nodes.map((n) => [n.id, n.position]),
  );
  assert.deepEqual(one.hulls, two.hulls);
  // Order of arrival must not change the answer either.
  const shuffled = layoutWorld([...nodes].reverse(), [...edges].reverse(), roles(map));
  assert.deepEqual(
    new Map(one.nodes.map((n) => [n.id, n.position])),
    new Map(shuffled.nodes.map((n) => [n.id, n.position])),
  );
}

// Nested regions keep nesting, and every level gets its own territory.
{
  const nodes = [region("root"), region("inner", "root"), card("a", "inner"), card("b", "inner")];
  const world = layoutWorld(nodes, [], roles({}));
  assert.ok(world.hulls["root"], "the root region has a territory");
  assert.ok(world.hulls["inner"], "a nested region has its own territory");
  const order = world.nodes.map((n) => n.id);
  assert.ok(order.indexOf("root") < order.indexOf("inner"));
  assert.ok(order.indexOf("inner") < order.indexOf("a"));
}

// ---- sequential(): the only door dagre still comes through ----
{
  const box = (id: string) => ({ id, w: CARD_WIDTH, h: CARD_HEIGHT });
  const chain = ["a", "b", "c", "d"].map(box);
  const chainLinks = [
    { source: "a", target: "b", types: ["calls" as RelationshipType] },
    { source: "b", target: "c", types: ["calls" as RelationshipType] },
    { source: "c", target: "d", types: ["calls" as RelationshipType] },
  ];
  assert.ok(sequential(chain, chainLinks), "a four-step pipeline is sequential");

  // A fan-out is not a pipeline: it is one thing with three helpers.
  const fan = ["a", "b", "c", "d"].map(box);
  const fanLinks = ["b", "c", "d"].map((t) => ({ source: "a", target: t, types: ["calls" as RelationshipType] }));
  assert.ok(!sequential(fan, fanLinks), "a fan-out is not sequential");

  // A cycle has no order to lay out.
  const ring = ["a", "b", "c"].map(box);
  const ringLinks = [
    { source: "a", target: "b", types: ["calls" as RelationshipType] },
    { source: "b", target: "c", types: ["calls" as RelationshipType] },
    { source: "c", target: "a", types: ["calls" as RelationshipType] },
  ];
  assert.ok(!sequential(ring, ringLinks), "a cycle is not sequential");

  // Two steps is a pair, not a pipeline.
  assert.ok(!sequential(["a", "b"].map(box), [chainLinks[0]]), "two steps is not a pipeline");

  // An unconnected member means the cell is not one flow.
  const stray = ["a", "b", "c", "d", "lonely"].map(box);
  assert.ok(!sequential(stray, chainLinks), "a cell with a stray member is not one flow");

  // Reference edges are not sequence.
  const refs = [
    { source: "a", target: "b", types: ["depends_on" as RelationshipType] },
    { source: "b", target: "c", types: ["depends_on" as RelationshipType] },
    { source: "c", target: "d", types: ["depends_on" as RelationshipType] },
  ];
  assert.ok(!sequential(chain, refs), "depends_on is not a flow");
}

// A compute cell that IS a pipeline comes out ranked top to bottom.
{
  const map: Record<string, Role | "mixed"> = { a: "compute", b: "compute", c: "compute", d: "compute" };
  const nodes = [region("box"), ...Object.keys(map).map((id) => card(id, "box"))];
  const edges = [link("a", "b", "calls"), link("b", "c", "calls"), link("c", "d", "calls")];
  const world = layoutWorld(nodes, edges, roles(map));
  const ys = ["a", "b", "c", "d"].map((id) => at(world.nodes, id).y);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] > ys[i - 1], "a pipeline runs downwards");
}

function inside(polygon: Array<{ x: number; y: number }>, point: { x: number; y: number }): boolean {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x)
      hit = !hit;
  }
  return hit;
}

console.log("nest.check ok");
